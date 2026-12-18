"""Install ReCaVSR in the selected engine, without launching or restarting it."""
import asyncio
import hashlib
import io
import json
import os
from pathlib import Path
import zipfile

import aiohttp
from aiohttp import web

from . import model_downloads, node_setup, recavsr

DEV_FILES = json.loads(Path(__file__).with_name('python_dev_catalog.json').read_text(encoding='utf-8'))
TRITON = {'2.4':'3.1', '2.5':'3.1', '2.6':'3.2', '2.7':'3.3', '2.8':'3.4', '2.9':'3.5',
          '2.10':'3.6', '2.11':'3.6', '2.12':'3.7', '2.13':'3.7', '2.14':'3.8', '2.15':'3.9'}
INSPECT = """
import importlib.metadata as m, importlib.util, json, sys, sysconfig
def version(name):
    try: return m.version(name)
    except m.PackageNotFoundError: return ''
print(json.dumps(dict(torch=version('torch'),triton=version('triton-windows' if sys.platform=='win32' else 'triton'),
    opencv=bool(importlib.util.find_spec('cv2')),platform=sys.platform,
    python=f'{sys.version_info.major}.{sys.version_info.minor}',base=sys.base_prefix,
    include=sysconfig.get_path('include'))))
"""


async def inspect(python):
    process = await asyncio.create_subprocess_exec(str(python), '-I', '-c', INSPECT,
        stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE,
        **({'creationflags':0x08000000} if os.name=='nt' else {}))
    try:
        output, _ = await asyncio.wait_for(process.communicate(), 30)
    except asyncio.TimeoutError:
        process.kill(); await process.wait()
        raise ValueError('Timed out inspecting ComfyUI Python.')
    if process.returncode:
        raise ValueError('Could not inspect ComfyUI Python.')
    return json.loads(output)


def requirements(info):
    minor = '.'.join(info['torch'].split('.')[:2])
    wanted = TRITON.get(minor)
    if wanted is None:
        raise ValueError('ReCaVSR automatic setup supports PyTorch 2.4–2.15. The installed Torch was left unchanged.')
    packages=[]
    if '.'.join(info['triton'].split('.')[:2]) != wanted:
        package='triton-windows' if info['platform']=='win32' else 'triton'
        # Pin the Windows version verified with this release's Torch 2.14 environment.
        packages.append(package+'==3.8.0.post29' if package=='triton-windows' and wanted=='3.8'
                        else package+'>='+wanted+',<'+wanted.split('.')[0]+'.'+str(int(wanted.split('.')[1])+1))
    if not info['opencv']:
        packages.append('opencv-python-headless>=4.9,<6')
    return packages


async def install_dependencies(setup, root, python, log):
    info=await inspect(python)
    if info['platform'] not in ('win32','linux'):
        raise ValueError('ReCaVSR INT8 automatic installation requires Windows/Linux and a compatible NVIDIA GPU.')
    packages=requirements(info)
    if info['platform']=='win32':
        base=Path(info['base']);include=Path(info['include'])
        lib=base/'libs'/('python'+info['python'].replace('.','')+'.lib')
        if not (include/'Python.h').is_file() or not lib.is_file():
            row=DEV_FILES.get(info['python'])
            if not row:
                raise ValueError('Python development files missing. Automatic Portable setup supports Python 3.10–3.13.')
            async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=120)) as session:
                async with session.get(row['url']) as response:
                    response.raise_for_status();data=await response.content.readexactly(row['size'])
                    if await response.content.read(1):raise ValueError('Python development download exceeds pinned size.')
            if hashlib.sha256(data).hexdigest()!=row['sha256']:
                raise ValueError('Python development archive checksum mismatch.')
            with zipfile.ZipFile(io.BytesIO(data)) as archive:
                for item in archive.infolist():
                    path=Path(item.filename)
                    if not path.parts or path.parts[0] not in ('include','libs'):raise ValueError('Unexpected Python archive path.')
                    target=(base/path).resolve()
                    if not target.is_relative_to(base.resolve()):raise ValueError('Unsafe Python archive path.')
                    if item.is_dir():target.mkdir(exist_ok=True,parents=True)
                    elif not target.exists():
                        target.parent.mkdir(exist_ok=True,parents=True)
                        with target.open('xb') as output:output.write(archive.read(item))
    if packages:
        # Never allow pip to replace the engine's Torch, NumPy or CUDA stack.
        await setup.command([python,'-I','-m','pip','install','--disable-pip-version-check',
            '--only-binary=:all:','--no-deps',*packages],root,log)
    verified=await inspect(python)
    if requirements(verified):raise ValueError('ReCaVSR dependencies did not finish installing. Retry setup.')


class Setup:
    def __init__(self, studio):
        self.studio=studio
        self.task=None
        self.job=dict(status='idle',message='')

    async def close(self):
        if self.task and not self.task.done():
            await self.task

    def describe(self,nodes,devices):
        result=recavsr.availability(nodes,devices)
        try:node_setup.engine_paths();error=''
        except ValueError as exc:error=str(exc)
        ids=(recavsr.MODEL_ID,'recavsr-prompt','recavsr-decoder')
        rows=[{**r,'job':self.studio.model_downloads.jobs.get(r['id'])} for r in self.studio.model_downloads.catalog(nodes)['models'] if r['id'] in ids]
        pack=next(p for p in node_setup.PACKS if p['id']=='recavsr')
        try:root,_=node_setup.engine_paths();on_disk=bool(node_setup.installed_directory(root,pack))
        except ValueError:on_disk=False
        return dict(**result,job=self.job,models=rows,install_error=error,node_installed=on_disk,
                    node_loaded=all(kind in nodes for kind in pack['nodes']))

    async def start(self):
        if self.task and not self.task.done():return self.job
        node_setup.engine_paths()
        if self.studio.node_setup.running:raise ValueError('Wait for the current node installation to finish.')
        await self.studio.node_setup.ensure_idle()
        self.job=dict(status='installing',message='Preparing ReCaVSR…')
        self.task=asyncio.create_task(self.install())
        return self.job

    async def install(self):
        try:
            await self.studio.node_setup.start(['recavsr'])
            if self.studio.node_setup.running:await self.studio.node_setup.task
            job=self.studio.node_setup.job
            if job['status']!='complete':raise ValueError(job['message'])
            await self.studio.model_downloads.start(recavsr.MODEL_ID)
            self.job=dict(status='complete',message='ReCaVSR files are being downloaded. Restart ComfyUI only if its new nodes are not loaded.')
        except Exception as exc:
            self.job=dict(status='failed',message=str(exc))


async def describe(request):
    studio=request.app['studio']
    try:nodes,devices=await asyncio.gather(studio.nodes(),studio.gpu_devices())
    except (aiohttp.ClientError,asyncio.TimeoutError):nodes,devices={},[]
    return web.json_response(studio.recavsr_setup.describe(nodes,devices))


async def install(request):
    return web.json_response(await request.app['studio'].recavsr_setup.start(),status=202)
