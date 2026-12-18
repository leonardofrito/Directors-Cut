"""Stage reviewed-video upscales and publish only after successful processing."""
import asyncio
import copy
import uuid

from aiohttp import web

from . import final_versions, recavsr, rtx_upscale, video
from .sequence import probe
from .storage import now, write_json


async def enqueue(request):
    studio = request.app['studio']
    pid, sid, did = (request.match_info[key] for key in ('project', 'shot', 'draft'))
    data = await request.json()
    method = data.get('method', 'rtx')
    if method not in ('rtx', 'recavsr'):
        raise ValueError('Choose RTX Upscale or ReCaVSR.')
    multiplier = recavsr.scale(data.get('scale', 2)) if method == 'recavsr' else 2
    if studio.node_setup.running:
        raise ValueError('Wait for node installation to finish before upscaling.')
    async with studio.upscale_locks.setdefault((pid, sid, did), asyncio.Lock()):
        project, shot, draft = final_versions.current(studio, pid, sid, did)
        if draft.get('finalization', {}).get('status') in final_versions.ACTIVE:
            return web.json_response(draft)
        if draft['status'] != 'succeeded' or not studio.store.file(pid, draft.get('file', '')).is_file():
            raise ValueError('Choose a completed video to upscale.')
        if any(d.get('postprocess', {}).get('source_draft_id') == did and d['status'] in final_versions.ACTIVE for d in shot['drafts']):
            raise ValueError('Wait for this video’s active upscale to finish.')
        nodes, devices = await asyncio.gather(studio.nodes(), studio.gpu_devices())
        ready = recavsr.availability(nodes, devices) if method == 'recavsr' else rtx_upscale.availability(nodes, devices)
        if not ready['ready']:
            raise ValueError('Install ReCaVSR in Settings → Video → Upscale, then reload ComfyUI nodes.' if method == 'recavsr'
                             else 'RTX Upscale needs a supported NVIDIA RTX GPU and the RTX Video Super Resolution node.')
        ident = uuid.uuid4().hex
        stem = f'shots/{sid}/upscale_{ident}'
        # Always upscale the currently reviewed MP4, including edited cuts and soundtrack.
        base = {key: copy.deepcopy(draft[key]) for key in (
            'file', 'workflow', 'settings', 'swap_segments', 'full_prompt') if key in draft}
        info = await probe(studio.store.file(pid, base['file']))
        sources = await rtx_upscale.prepare_cuts(studio.store,pid,draft,stem) if base.get('swap_segments') else [
            dict(id='vsr_' + did, file=base['file'], media_type='video', index=1)]
        parts=[]
        for source in sources:
            uploaded = await studio.upload_references(project, [source])
            index=source['index'];part_stem=stem+f'.part{index:02}'
            prefix = f'video/DirectorsCut/{pid}/{sid}/Upscale/{ident}/part{index:02}'
            graph = recavsr.build_graph(uploaded[0]['comfy_image'], prefix, multiplier) if method == 'recavsr' else rtx_upscale.build_graph(uploaded[0]['comfy_image'], prefix, nodes)
            video.validate_graph_links(graph, nodes)
            workflow=part_stem+'.workflow.json'
            write_json(studio.store.file(pid,workflow),graph)
            parts.append(dict(index=index,workflow=workflow,generated=part_stem+'.generated.mp4',
                output=part_stem+'.mp4',frames=source.get('frames'),status='queued'))
        project, shot, draft = final_versions.current(studio, pid, sid, did)
        if draft['status'] != 'succeeded' or draft['file'] != base['file']:
            raise ValueError('This video changed while preparing its upscale.')
        previous = {key: copy.deepcopy(draft.get(key)) for key in (
            'file', 'workflow', 'settings', 'swap_segments', 'job_id', 'postprocess', 'media_revision')}
        draft.setdefault('draft_base', base)
        draft['finalization'] = dict(id=ident, kind='upscale', method=method, scale=multiplier,
            status='queued', megapixels=info['width'] * info['height'] * multiplier**2 / 1024**2,
            base=base, source_info=info, file=stem+'.mp4', created_at=now(), previous=previous,
            parts=parts)
        studio.queue_serial += 1
        draft.update(status='queued', job_id=None, queue_order=studio.queue_serial)
        for key in ('cancel_requested', 'cancel_sent', 'error'):
            draft.pop(key, None)
        studio.progress.pop(did, None)
        studio.store.save(project)
        studio.queue.put_nowait((pid, sid, did))
        return web.json_response(draft, status=201)
