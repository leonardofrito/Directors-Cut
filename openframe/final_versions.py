"""Finalize a reviewed video without sampling its base again; commit to the same take."""
import asyncio
import copy
import json
import math
import os
import shutil
import uuid
from pathlib import Path

import aiohttp
from aiohttp import web

from . import video, video_resolution, swap_cuts, tara
from .catalog import prune
from .motion_reference import run_ffmpeg
from .provider import GenerationCancelled
from .sequence import probe
from .storage import now, write_json

ACTIVE = {'queued', 'submitting', 'pending', 'running', 'downloading'}


async def upload_latent(path):
    base = os.environ.get('OPENFRAME_COMFY_URL', 'http://127.0.0.1:8188')
    async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=300)) as session:
        with path.open('rb') as content:
            payload = aiohttp.FormData()
            payload.add_field('image', content, filename=uuid.uuid4().hex + '.latent', content_type='application/octet-stream')
            payload.add_field('subfolder', 'DirectorsCut/latents')
            payload.add_field('overwrite', 'false')
            async with session.post(base + '/upload/image', data=payload) as response:
                response.raise_for_status()
                result = await response.json()
    return '/'.join(filter(None, [result.get('subfolder', ''), result['name']]))


def resume_graph(graph, settings, caption, target_mp, prefix, nodes, latents=None, media=None, info=None):
    """Replace the first sampler with saved tensors or an MP4 encode, then prune it away."""
    graph = copy.deepcopy(graph)
    encoder = graph['136']['inputs']
    encoder['prompt'] = caption
    for key in list(encoder):
        if key.startswith(('ref_videos.', 'ref_video_audios.', 'ref_audios.')):
            del encoder[key]
    settings = {**settings, 'video_quality':'final', 'defer_final':False, 'final_megapixels':target_mp,
                'swap_ratio':f"{encoder['width']}:{encoder['height']}"}
    if latents:
        for kind in ('video', 'audio'):
            graph['dc_resume_' + kind] = dict(class_type='LoadLatent', inputs=dict(latent=latents[kind]))
        graph['125'] = dict(class_type='LTXVConcatAVLatent', inputs=dict(
            video_latent=['dc_resume_video',0], audio_latent=['dc_resume_audio',0]))
    else:
        count = info['frames']
        length = max(encoder['length'], count)
        length += (5-length) % 17
        encoder['length'] = length
        saved = {**settings, 'duration':length/24, 'swap_ratio':f"{info['width']}:{info['height']}",
                 'megapixels':info['width']*info['height']/1024**2}
        frames, audio = tara.load_range(graph, dict(comfy_image=media, start_time=0, frame_count=count), saved, nodes)
        graph['dc_resume_video'] = dict(class_type='VAEEncode', inputs=dict(pixels=frames, vae=['119',0]))
        graph['dc_resume_audio_template'] = dict(class_type='LTXVSeparateAVLatent', inputs=dict(av_latent=['136',1]))
        graph['125'] = dict(class_type='LTXVConcatAVLatent', inputs=dict(
            video_latent=['dc_resume_video',0], audio_latent=['dc_resume_audio_template',1]))
    video_resolution.attach(graph, settings, nodes)
    if not latents and info.get('audio'):
        graph['dc_final_guide']['inputs']['audio'] = audio
    graph['92']['inputs']['filename_prefix'] = prefix
    result = prune(graph, '92')
    video.validate_graph_links(result, nodes)
    return result


def current(studio, pid, sid, did):
    project = studio.store.load(pid)
    shot = studio.store.shot(project, sid)
    draft = next((d for d in shot['drafts'] if d['id'] == did), None)
    if shot.get('mode') != 'video' or draft is None:
        raise ValueError('Choose a video take.')
    return project, shot, draft


async def enqueue(request):
    studio = request.app['studio']
    pid, sid, did = (request.match_info[key] for key in ('project', 'shot', 'draft'))
    data = await request.json()
    target_mp = data.get('megapixels')
    if isinstance(target_mp, bool) or not isinstance(target_mp, (int, float)) or not math.isfinite(target_mp) or not .2 <= target_mp <= 2:
        raise ValueError('Choose a final resolution between 0.2 and 2 MP.')
    async with studio.upscale_locks.setdefault((pid,sid,did), asyncio.Lock()):
        project, shot, draft = current(studio,pid,sid,did)
        if draft.get('finalization', {}).get('status') in ACTIVE:
            return web.json_response(draft)
        if draft['status'] != 'succeeded' or not studio.store.file(pid,draft['file']).is_file():
            raise ValueError('Choose a completed video before generating its final version.')
        if any(d.get('postprocess',{}).get('source_draft_id') == did and d['status'] in ACTIVE for d in shot['drafts']):
            raise ValueError('Wait for this take’s active upscale to finish.')
        minimum = draft['settings']['megapixels'] * draft.get('postprocess',{}).get('scale',1)**2
        if target_mp + 1e-6 < minimum:
            raise ValueError('Choose a final resolution at least as large as this take.')
        nodes = await studio.nodes()
        if not video_resolution.availability(nodes)['deferred']:
            raise ValueError('Connect the H3 latent upscaler before finalizing this take.')
        base = copy.deepcopy(draft.get('draft_base') or {key:draft[key] for key in (
            'file','workflow','settings','swap_segments','full_prompt','draft_latents') if key in draft})
        ident = uuid.uuid4().hex
        stem = f'shots/{sid}/final_{ident}'
        source_parts = base.get('swap_segments') or [dict(index=1,workflow=base['workflow'],
            generated=base['file'],output=base['file'],draft_latents=base.get('draft_latents'))]
        parts = []
        for original in source_parts:
            index = original['index']
            prefix = stem + f'.part{index:02}'
            graph = json.loads(studio.store.file(pid,original['workflow']).read_text(encoding='utf-8'))
            if '136' not in graph:
                graph, _ = video.build_graph({**base['settings'],'video_quality':'draft','prompt_enhancer':False},prefix,nodes)
            caption = original.get('executed_prompt') or base.get('full_prompt') or base['settings']['prompt']
            cache = original.get('draft_latents') or {}
            folder = Path(original.get('generated',original['output'])).parent
            cached = {kind:studio.store.file(pid,(folder/name).as_posix()) for kind,name in cache.items()}
            latents = None
            if all(kind in cached and cached[kind].is_file() for kind in ('video','audio')):
                latents = {kind:await upload_latent(cached[kind]) for kind in ('video','audio')}
            media, info = None, None
            if latents is None:
                source_file = original.get('generated',original['output'])
                if not studio.store.file(pid,source_file).is_file():source_file=original['output']
                info = await probe(studio.store.file(pid,source_file))
                media = (await studio.upload_references(project,[dict(id=uuid.uuid4().hex,file=source_file,media_type='video')]))[0]['comfy_image']
            final_graph = resume_graph(graph,base['settings'],caption,target_mp,
                f'video/DirectorsCut/{pid}/{sid}/Final/{ident}/part{index:02}',nodes,latents,media,info)
            workflow = prefix + '.workflow.json'
            write_json(studio.store.file(pid,workflow),final_graph)
            parts.append(dict(index=index,workflow=workflow,generated=prefix+'.generated.mp4',output=prefix+'.mp4',
                frames=original.get('frames'),start_frame=original.get('start_frame'),end_frame=original.get('end_frame'),
                generation_frames=final_graph['dc_final_conditioning']['inputs']['length'],status='queued'))
        project, shot, draft = current(studio,pid,sid,did)
        if draft['status'] != 'succeeded':raise ValueError('This take changed while preparing its final version.')
        draft['draft_base'] = base
        draft['finalization'] = dict(id=ident,status='queued',megapixels=target_mp,parts=parts,file=stem+'.mp4',
                                    created_at=now(),previous={key:copy.deepcopy(draft.get(key)) for key in (
                                        'file','workflow','settings','swap_segments','job_id','postprocess','media_revision')})
        studio.queue_serial += 1
        draft.update(status='queued',job_id=None,queue_order=studio.queue_serial)
        for key in ('cancel_requested','cancel_sent','error'):draft.pop(key,None)
        studio.progress.pop(did,None)
        studio.store.save(project)
        studio.queue.put_nowait((pid,sid,did))
        return web.json_response(draft,status=201)


def fail(studio, pid, sid, did, message, status='failed'):
    project, shot, draft = current(studio,pid,sid,did)
    pending = draft['finalization']
    pending.update(status=status,error=message)
    draft.update(status='succeeded')
    for key in ('cancel_requested','cancel_sent'):draft.pop(key,None)
    draft['job_id'] = pending['previous'].get('job_id')
    studio.progress.pop(did,None)
    studio.store.save(project)


async def generate(studio, pid, sid, draft, update):
    store = studio.store
    state = copy.deepcopy(draft['finalization'])
    def cancelled():
        active = current(studio,pid,sid,draft['id'])[2]
        if active.get('cancel_requested') or active['status'] == 'cancelled':raise GenerationCancelled()
    for part in state['parts']:
        cancelled()
        output = store.file(pid,part['output'])
        if part['status']=='succeeded' and output.is_file():continue
        async def part_update(**changes):
            if changes.get('job_id'):part['job_id']=changes['job_id']
            state['status']='running'
            # Preserve confirmed queue waits for the generation timer.
            status = changes.get('status')
            changes.update(finalization=state,status=status if status in ('queued','pending') else 'running',
                           segment_number=part['index'],segment_count=len(state['parts']))
            if 'stage' in changes:changes['stage']=('Upscale · ' if state.get('kind')=='upscale' else 'Final · ')+changes['stage']
            await update(**changes)
        graph = json.loads(store.file(pid,part['workflow']).read_text(encoding='utf-8'))
        generated = store.file(pid,part['generated'])
        await studio.provider.generate(graph,generated,part_update,part.get('job_id'))
        cancelled()
        if part.get('frames') is not None:
            await swap_cuts.trim_part(generated,output,part['frames'])
        else:
            # Keep the exact reviewed MP4 duration, including its existing soundtrack.
            source = store.file(pid,state.get('base',draft['draft_base'])['file'])
            source_info = await probe(source)
            await run_ffmpeg('-i',generated,'-i',source,'-map','0:v:0','-map','1:a:0?',
                '-t',source_info['duration'],'-c:v','copy','-c:a','aac','-y',output)
        part['status']='succeeded'
        await update(finalization=state,job_id=None)
    cancelled()
    target = store.file(pid,state['file'])
    source_base=state.get('base',draft['draft_base'])
    if source_base.get('swap_segments'):
        await swap_cuts.assemble([store.file(pid,p['output']) for p in state['parts']],
            store.file(pid,source_base['file']),target,sum(p['frames'] for p in state['parts']))
    else:
        # Unique paths: the reviewed draft is never overwritten before success.
        shutil.copy2(store.file(pid,state['parts'][0]['output']),target)
    cancelled()
    project, shot, result = current(studio,pid,sid,draft['id'])
    previous = state.pop('previous')
    result.setdefault('media_versions',[]).append(dict(file=previous['file'],workflow=previous['workflow'],
        settings=previous['settings'],created_at=now()))
    state.update(status='succeeded',completed_at=now())
    result.update(file=state['file'],workflow=state['parts'][0]['workflow'],finalization=state,
        media_revision=state['id'],status='succeeded',job_id=None)
    if state.get('kind')=='upscale':
        # Generation controls keep the original generation size when settings are reused.
        result['settings']=previous['settings']
        result['workflow']=previous['workflow']
        result['upscale_workflow']=state['parts'][0]['workflow']
        result['postprocess']=dict(type=state['method']+'-upscale',scale=state['scale'],
            source_file=previous['file'],megapixels=state['megapixels'])
        for key in ('video_quality','defer_final','draft_megapixels','final_megapixels'):
            result['settings'].pop(key,None)
    else:
        result['settings']={**previous['settings'],'video_quality':'final','defer_final':False,
            'megapixels':state['megapixels'],'final_megapixels':state['megapixels']}
    if source_base.get('swap_segments'):
        originals={p['index']:p for p in source_base['swap_segments']}
        result['swap_segments']=[{**originals[p['index']],**p,
            'workflow':originals[p['index']]['workflow'],'final_workflow':p['workflow']} for p in state['parts']]
    if state.get('kind')!='upscale' and result.get('postprocess',{}).get('type')=='rtx-upscale':result.pop('postprocess')
    for key in ('cancel_requested','cancel_sent','error'):result.pop(key,None)
    if (shot.get('approved') or {}).get('draft_id')==draft['id']:shot['approved']['file']=state['file']
    studio.store.save(project)
    studio.progress.pop(draft['id'],None)
