"""Voice design, reference TTS and voice conversion on the shared Comfy queue."""
import asyncio
import json
import math
import uuid
from pathlib import Path

from aiohttp import web
from aiohttp import ClientError

from .audio_reference import waveform
from .motion_reference import run_ffmpeg
from .provider import GenerationCancelled
from .storage import now, write_json
from .video import validate_graph_links

APP = 'audio-studio'
LANGUAGES = ['Auto', 'Portuguese', 'English', 'Spanish', 'French', 'German', 'Italian', 'Japanese', 'Korean', 'Chinese', 'Russian']
VIDEO = {'.mp4', '.mov', '.mkv', '.webm', '.m4v'}
AUDIO = {'.wav', '.mp3', '.flac', '.ogg', '.m4a', '.aac', '.aiff', '.aif', '.opus'}


def workspace(studio):
    project = next((p for p in studio.store.list() if p.get('system_workspace') == APP), None)
    if project is None:
        project = studio.store.create('Audio Studio')
        project['system_workspace'] = APP
        project['shots'] = [dict(id='shot_001', title='Audio Studio', mode='audio', studio_app=APP, drafts=[], approved=None)]
        studio.store.save(project)
    return project


def describe(studio, project):
    shot = project['shots'][0]
    return dict(id=project['id'], shot_id=shot['id'], media=project.get('audio_media', []),
                takes=[{**d, **studio.progress.get(d['id'], {})} for d in shot['drafts']])


async def session(request):
    studio = request.app['studio']
    async with studio.audio_studio_lock:
        return web.json_response(describe(studio, workspace(studio)))


async def capabilities(request):
    try:
        nodes = await request.app['studio'].nodes()
    except (OSError, asyncio.TimeoutError, ClientError):
        # An offline engine must not hide the user's saved recordings.
        return web.json_response(dict(online=False, design_fast=False, design_standard=False, clone=False, swap=False,
                                      message='Connect ComfyUI in Settings to generate audio.'))
    return web.json_response(dict(online=True, design_fast='FasterQwen3TTSVoiceDesign' in nodes and 'SaveFasterQwen3TTSAudio' in nodes,
        design_standard='Qwen3TTSVoiceDesign' in nodes and 'SaveQwen3TTSAudio' in nodes,
        clone='Qwen3TTSVoiceClone' in nodes and 'SaveQwen3TTSAudio' in nodes,
        swap='SeedVCVoiceSwap' in nodes and 'target_audio' in nodes['SeedVCVoiceSwap']['input'].get('optional', {})))


async def upload(request):
    studio = request.app['studio']
    async with studio.audio_studio_lock:
        project = workspace(studio)
    kind = request.match_info['kind']
    reader = await request.multipart()
    part = await reader.next()
    if part is None or part.name != 'media' or not part.filename:
        raise ValueError('Choose audio or a video with speech.')
    suffix = Path(part.filename).suffix.lower()
    if suffix not in AUDIO | VIDEO:
        raise ValueError('Choose a supported audio or video file.')
    limit = (128 if suffix in VIDEO else 64) * 1024 * 1024
    ident = uuid.uuid4().hex
    stem = f'audio/media/{ident}'
    original = studio.store.file(project['id'], stem + suffix)
    # Separate paths even when the uploaded recording already is WAV.
    normalized = studio.store.file(project['id'], stem + '.speech.wav')
    original.parent.mkdir(parents=True, exist_ok=True)
    complete = False
    try:
        size = 0
        with original.open('xb') as output:
            while chunk := await part.read_chunk(1024 * 1024):
                size += len(chunk)
                if size > limit:
                    raise ValueError('Choose audio up to 64 MB or video up to 128 MB.')
                await asyncio.to_thread(output.write, chunk)
        # Only target references are limited to the model's 25 second context.
        arguments = ['-threads', '2', '-i', original]
        if kind == 'voice':
            arguments += ['-t', '25']
        arguments += ['-vn', '-ac', '2', '-ar', '48000', '-c:a', 'pcm_s16le', '-threads', '2', '-y', normalized]
        await run_ffmpeg(*arguments, error_message='No readable speech track found in this file.')
        duration, peaks = await asyncio.to_thread(waveform, normalized)
        if duration < (1 if kind == 'voice' else .25):
            raise ValueError('Use a voice reference of at least 1 second and source audio of at least 0.25 seconds.')
        if duration > 600:
            raise ValueError('Use a source clip of up to 10 minutes.')
        item = dict(id=ident, kind=kind, name=Path(part.filename).name[:120], file=stem + '.speech.wav',
                    original=stem + suffix, video=suffix in VIDEO, duration=round(duration, 3), waveform=peaks, created_at=now())
        async with studio.audio_studio_lock:
            project = studio.store.load(project['id'])
            project.setdefault('audio_media', []).append(item)
            studio.store.save(project)
        complete = True
        return web.json_response(item, status=201)
    finally:
        if not complete:
            original.unlink(missing_ok=True)
            normalized.unlink(missing_ok=True)


def settings(data, project):
    operation = data.get('operation', 'design')
    if operation not in ('design', 'clone', 'swap'):
        raise ValueError('Choose Create voice, Speak with a voice or Voice swap.')
    engine = data.get('engine', 'fast') if operation == 'design' else 'standard' if operation == 'clone' else 'seedvc'
    if engine not in ('fast', 'standard', 'seedvc') or operation == 'design' and engine == 'seedvc':
        raise ValueError('Choose Fast or Standard Qwen.')
    result = dict(studio_app=APP, operation=operation, engine=engine,
                  title=str(data.get('title') or {'design': 'New voice', 'clone': 'New speech', 'swap': 'Voice swap'}[operation]).strip()[:120])
    seed = data.get('seed', -1)
    if isinstance(seed, bool) or not isinstance(seed, int) or not -1 <= seed <= 0xffffffffffffffff:
        raise ValueError('Seed must be an integer, or -1 for random.')
    result['seed'] = uuid.uuid4().int & 0xffffffff if seed == -1 else seed
    if operation in ('design', 'clone'):
        result['text'] = str(data.get('text') or '').strip()
        result['language'] = data.get('language', 'Portuguese')
        if not result['text'] or len(result['text']) > 4000 or result['language'] not in LANGUAGES:
            raise ValueError('Enter up to 4,000 characters and choose a supported language.')
    if operation == 'design':
        result['instruct'] = str(data.get('instruct') or '').strip()
        if not result['instruct'] or len(result['instruct']) > 4000:
            raise ValueError('Describe the voice in up to 4,000 characters.')
    media = project.get('audio_media', [])
    if operation in ('clone', 'swap'):
        voice = next((m for m in media if m['id'] == data.get('voice_id')), None)
        if voice is None:
            raise ValueError('Upload or choose the target voice.')
        result['voice'] = dict(voice)
    if operation == 'clone':
        result['reference_text'] = str(data.get('reference_text') or '').strip()[:4000]
    if operation == 'swap':
        source = next((m for m in media if m['id'] == data.get('source_id') and m['kind'] == 'source'), None)
        if source is None:
            raise ValueError('Upload the source audio or video.')
        result['source'] = dict(source)
        if not isinstance(data.get('keep_background', True), bool):
            raise ValueError('Keep background must be on or off.')
        result['keep_background'] = data.get('keep_background', True)
        steps, cfg = data.get('steps', 25), data.get('cfg', .5)
        if isinstance(steps, bool) or not isinstance(steps, int) or not 1 <= steps <= 100:
            raise ValueError('Use 1–100 conversion steps.')
        if isinstance(cfg, bool) or not isinstance(cfg, (int, float)) or not math.isfinite(cfg) or not 0 <= cfg <= 1:
            raise ValueError('Voice similarity must be between 0 and 1.')
        result.update(steps=steps, cfg=cfg)
    return result


def build_graph(config, uploads, prefix):
    operation = config['operation']
    if operation == 'swap':
        return {
            'source': dict(class_type='LoadAudio', inputs=dict(audio=uploads['source'])),
            'voice': dict(class_type='LoadAudio', inputs=dict(audio=uploads['voice'])),
            'convert': dict(class_type='SeedVCVoiceSwap', inputs=dict(audio=['source', 0], target_audio=['voice', 0],
                enabled=True, voice_sample='(none)', keep_background=config['keep_background'], mode='speech',
                singing_pitch='original', steps=config['steps'], cfg=config['cfg'], seed=config['seed'], wan2gp_ckpts_path='')),
            'output': dict(class_type='SaveAudioAdvanced', inputs=dict(audio=['convert', 0], filename_prefix=prefix, format='flac')),
        }
    fast = config['engine'] == 'fast'
    inputs = dict(text=config['text'], language=config['language'], seed=config['seed'])
    if operation == 'design':
        inputs.update(instruct=config['instruct'], candidate_count=1)
        kind = 'FasterQwen3TTSVoiceDesign' if fast else 'Qwen3TTSVoiceDesign'
    else:
        kind = 'Qwen3TTSVoiceClone'
        inputs.update(reference_audio=['voice', 0], reference_text=config['reference_text'])
    graph = dict(generate=dict(class_type=kind, inputs=inputs),
                 output=dict(class_type='SaveFasterQwen3TTSAudio' if fast else 'SaveQwen3TTSAudio',
                             inputs=dict(audio_batch=['generate', 0], filename_prefix=prefix, number_candidates=False)))
    if operation == 'clone':
        graph['voice'] = dict(class_type='LoadAudio', inputs=dict(audio=uploads['voice']))
    return graph


async def enqueue(request):
    studio = request.app['studio']
    data = await request.json()
    token = data.get('request_id')
    if not isinstance(token, str) or len(token) > 80 or not token:
        raise ValueError('A submission identifier is required.')
    async with studio.audio_studio_lock:
        project = workspace(studio)
        shot = project['shots'][0]
        previous = next((d for d in shot['drafts'] if d.get('request_id') == token), None)
        if previous:
            return web.json_response(previous)
        config = settings(data, project)
        nodes = await studio.nodes()
        needed = {'source': config['source']} if config['operation'] == 'swap' else {}
        if config.get('voice'):
            needed['voice'] = config['voice']
        uploads = {}
        for name, ref in needed.items():
            uploaded = await studio.upload_references(project, [{**ref, 'media_type': 'audio'}])
            uploads[name] = uploaded[0]['comfy_image']
        ident = uuid.uuid4().hex
        graph = build_graph(config, uploads, f'audio/DirectorsCut/{project["id"]}/{ident}')
        missing = [n['class_type'] for n in graph.values() if n['class_type'] not in nodes]
        if missing:
            raise ValueError('Load the required ComfyUI audio nodes: ' + ', '.join(sorted(set(missing))))
        if config['operation'] == 'swap' and 'target_audio' not in nodes['SeedVCVoiceSwap']['input'].get('optional', {}):
            raise ValueError('Load the installed Seed-VC node with target voice upload support.')
        validate_graph_links(graph, nodes)
        # Uploads can yield while another queued take updates the same workspace.
        project = studio.store.load(project['id'])
        shot = project['shots'][0]
        stem = f'audio/takes/{ident}'
        ext = '.flac' if config['operation'] == 'swap' else '.wav'
        is_video = config['operation'] == 'swap' and config['source']['video']
        draft = dict(id=ident, number=max((d.get('number', 0) for d in shot['drafts']), default=0) + 1,
                     status='queued', settings=config, request_id=token, created_at=now(),
                     file=stem + ('.mp4' if is_video else ext), workflow=stem + '.workflow.json',
                     audio_file=stem + ext, media_type='video' if is_video else 'audio')
        write_json(studio.store.file(project['id'], draft['workflow']), graph)
        studio.queue_serial += 1
        draft['queue_order'] = studio.queue_serial
        shot['drafts'].append(draft)
        studio.store.save(project)
        studio.queue.put_nowait((project['id'], shot['id'], ident))
        return web.json_response(draft, status=201)


async def generate(studio, pid, sid, draft, update):
    await update(status='submitting' if not draft.get('job_id') else 'running')
    graph = json.loads(studio.store.file(pid, draft['workflow']).read_text(encoding='utf-8'))
    audio = studio.store.file(pid, draft['audio_file'])
    audio.parent.mkdir(parents=True, exist_ok=True)
    await studio.provider.generate(graph, audio, update, draft.get('job_id'))
    def cancelled():
        current = studio.store.shot(studio.store.load(pid), sid)
        if next(d for d in current['drafts'] if d['id'] == draft['id']).get('cancel_requested'):
            raise GenerationCancelled()
    cancelled()
    if draft['media_type'] == 'video':
        cancelled()
        await update(status='downloading', stage='Adding the converted voice to your video', sampling=False, audio_postprocess=True)
        source = studio.store.file(pid, draft['settings']['source']['original'])
        target = studio.store.file(pid, draft['file'])
        staging = target.with_name(target.stem + '.staging.mp4')
        try:
            common = ['-threads', '2', '-i', source, '-i', audio, '-map', '0:v:0', '-map', '1:a:0',
                      '-af', 'apad', '-shortest', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart']
            try:
                await run_ffmpeg(*common, '-c:v', 'copy', '-y', staging, error_message='This video codec needs re-encoding for MP4.')
            except ValueError:
                await run_ffmpeg(*common, '-c:v', 'libx264', '-preset', 'fast', '-crf', '18', '-pix_fmt', 'yuv420p',
                                 '-threads', '2', '-y', staging, error_message='Could not save the video with its new voice.')
            cancelled()
            staging.replace(target)
        finally:
            staging.unlink(missing_ok=True)
    await update(status='succeeded', progress=1, stage='Complete', sampling=False)


async def use_voice(request):
    studio = request.app['studio']
    async with studio.audio_studio_lock:
        project = workspace(studio)
        draft = next((d for d in project['shots'][0]['drafts'] if d['id'] == request.match_info['take']), None)
        if not draft or draft['status'] != 'succeeded':
            raise ValueError('Choose a completed recording.')
        previous = next((m for m in project.get('audio_media', []) if m.get('take_id') == draft['id']), None)
        if previous:
            return web.json_response(previous)
        # Normalize the selected output as a portable WAV reference, without new inference.
        ident = uuid.uuid4().hex
        relative = f'audio/media/{ident}.speech.wav'
        path = studio.store.file(project['id'], relative)
        path.parent.mkdir(parents=True, exist_ok=True)
        try:
            await run_ffmpeg('-i', studio.store.file(project['id'], draft['audio_file']), '-t', '25', '-vn', '-ac', '2',
                             '-ar', '48000', '-c:a', 'pcm_s16le', '-y', path)
            duration, peaks = await asyncio.to_thread(waveform, path)
            if duration < 1:
                raise ValueError('Choose a voice sample of at least one second.')
            project = studio.store.load(project['id'])
            item = dict(id=ident, kind='voice', name=draft['settings']['title'], file=relative, original=relative,
                        video=False, duration=duration, waveform=peaks, take_id=draft['id'], created_at=now(),
                        text=draft['settings'].get('text', '') if duration < 24.99 else '')
            project.setdefault('audio_media', []).append(item)
            studio.store.save(project)
        except BaseException:
            path.unlink(missing_ok=True)
            raise
        return web.json_response(item, status=201)
