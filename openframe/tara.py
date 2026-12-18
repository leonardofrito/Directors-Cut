"""TARA's saved Motion Edit workflow: ranged video and grounded Qwen prompt writer."""
from pathlib import Path

from . import video_prompt

WORKFLOWS = Path(__file__).resolve().parent.parent / 'workflows/video'


def load_range(graph, motion, saved, nodes):
    required = ('VHS_LoadVideoFFmpeg', 'ImageFromBatch', 'RepeatImageBatch', 'ImageBatch')
    if nodes is not None:
        missing = [name for name in required if name not in nodes]
        if missing:
            raise ValueError('TARA video range requires: ' + ', '.join(missing))
    from .provider import image_dimensions
    dims = image_dimensions(saved.get('swap_ratio', saved['ratio']), saved['megapixels'], minimum=.2)
    count = motion['frame_count']
    graph['dc_motion_video'] = dict(class_type='VHS_LoadVideoFFmpeg', inputs=dict(
        video=motion['comfy_image'], force_rate=24, custom_width=dims['width'], custom_height=dims['height'],
        frame_load_cap=count, start_time=motion['start_time'], format='None'))
    frames = ['dc_motion_video', 0]
    padding = round(saved['duration'] * 24) - count
    if padding > 0:
        graph['dc_motion_last'] = dict(class_type='ImageFromBatch', inputs=dict(
            image=frames, batch_index=count - 1, length=1))
        graph['dc_motion_pad'] = dict(class_type='RepeatImageBatch', inputs=dict(
            image=['dc_motion_last', 0], amount=padding))
        graph['dc_motion_padded'] = dict(class_type='ImageBatch', inputs=dict(
            image1=frames, image2=['dc_motion_pad', 0]))
        frames = ['dc_motion_padded', 0]
    return frames, ['dc_motion_video', 2]


def attach_prompt(graph, prompt, saved, nodes, image_nodes):
    selected = saved.get('enhancer_model') or video_prompt.availability(nodes)['default']
    if not selected or selected not in video_prompt.availability(nodes)['files']:
        raise ValueError('Choose an installed Qwen3.5 4B prompt writer in Engine settings.')
    guide = graph['136']['inputs'].get('ref_videos.ref_video_0')
    if guide is None:
        raise ValueError('TARA prompt writer needs the source video.')
    graph['dc_tara_prompt_clip'] = dict(class_type='CLIPLoader', inputs=dict(
        clip_name=selected, type='minimax', device='default'))
    graph['dc_tara_prompt_frames'] = dict(class_type='VHS_SelectEveryNthImage', inputs=dict(
        images=guide, select_every_nth=24, skip_first_images=0))
    graph['dc_tara_prompt_guide_fit'] = dict(class_type='ResizeAndPadImage', inputs=dict(
        image=['dc_tara_prompt_frames', 0], target_width=512, target_height=512,
        padding_color='black', interpolation='area'))
    generation = dict(clip=['dc_tara_prompt_clip', 0], sampling_mode='on',
        **{'sampling_mode.temperature': .7, 'sampling_mode.top_k': 64,
           'sampling_mode.top_p': .95, 'sampling_mode.min_p': .05,
           'sampling_mode.repetition_penalty': 1.05, 'sampling_mode.seed': saved['seed'],
           'sampling_mode.presence_penalty': 0}, thinking=False, use_default_template=True, mtp='auto')
    graph['dc_tara_guide_description'] = dict(class_type='TextGenerate', inputs=dict(
        generation, image=['dc_tara_prompt_guide_fit', 0], max_length=600,
        prompt=(WORKFLOWS / 'TARA_guide_description.txt').read_text(encoding='utf-8')))
    template = (WORKFLOWS / 'TARA_prompt_template.txt').read_text(encoding='utf-8')
    template = template.replace('{pictures}', str(len(image_nodes)))
    graph['dc_tara_request'] = dict(class_type='PrimitiveStringMultiline', inputs=dict(value=prompt))
    graph['dc_tara_prompt_request'] = dict(class_type='StringReplace', inputs=dict(
        string=template, find='{request}', replace=['dc_tara_request', 0]))
    graph['dc_tara_prompt_instructions'] = dict(class_type='StringReplace', inputs=dict(
        string=['dc_tara_prompt_request', 0], find='{guide}', replace=['dc_tara_guide_description', 0]))
    for i, key in enumerate(image_nodes):
        graph[f'dc_tara_prompt_image_{i}'] = dict(class_type='ResizeAndPadImage', inputs=dict(
            image=[key, 0], target_width=768, target_height=768,
            padding_color='black', interpolation='area'))
    graph['dc_tara_prompt_images'] = dict(class_type='BatchImagesNode', inputs={
        f'images.image{i}': [f'dc_tara_prompt_image_{i}', 0] for i in range(len(image_nodes))})
    graph['dc_tara_prompt_writer'] = dict(class_type='TextGenerate', inputs=dict(
        generation, image=['dc_tara_prompt_images', 0], max_length=2048,
        prompt=['dc_tara_prompt_instructions', 0]))
    graph['136']['inputs']['prompt'] = ['dc_tara_prompt_writer', 0]
    graph['dc_enhanced_preview'] = dict(class_type='PreviewAny', inputs=dict(
        source=['dc_tara_prompt_writer', 0]))
