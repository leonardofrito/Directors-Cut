"""One generation size. Legacy refinement helpers only resume previously queued work."""
import math

from .provider import image_dimensions


def upscaler_files(nodes):
    field = nodes.get('MinimaxH3LatentUpscaler3D', {}).get('input', {}).get('required', {}).get('model_name', [])
    if not field:
        return []
    return field[0] if isinstance(field[0], list) else field[1].get('options', [])


def availability(nodes):
    required = ('MinimaxH3LatentUpscaler3D', 'LTXVConcatAVLatent', 'MiniMaxH3AddGuide', 'ManualSigmas')
    missing = ['Node: ' + kind for kind in required if kind not in nodes]
    if not any('minimax' in file.lower() and 'h3' in file.lower()
               for file in upscaler_files(nodes)):
        missing.append('MiniMax H3 latent upscaler model')
    return dict(ready=not missing, missing=missing, deferred=not missing and all(
        kind in nodes for kind in ('SaveLatent', 'LoadLatent', 'VAEEncode')))


def cache_draft(graph, prefix):
    for name, slot in (('video', 0), ('audio', 1)):
        graph['dc_draft_' + name + '_latent'] = dict(class_type='SaveLatent', inputs=dict(
            samples=['160', slot], filename_prefix=prefix + '/draft-' + name))


def settings(data):
    # Old dual-size snapshots reuse their base size; all new generation has one pass.
    value = data.get('megapixels', data.get('draft_megapixels', .4))
    if data.get('video_quality') == 'final':
        value = data.get('draft_megapixels', value)
    if isinstance(value, str):
        value = float(value)
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value) or not .2 <= value <= 2:
        raise ValueError('Choose a video resolution between 0.2 and 2 megapixels.')
    return dict(megapixels=float(value))


def attach(graph, saved, nodes):
    if saved.get('video_quality', 'draft') != 'final' or saved.get('defer_final', False):
        return
    required = ('MinimaxH3LatentUpscaler3D', 'LTXVConcatAVLatent', 'MiniMaxH3AddGuide', 'ManualSigmas')
    if nodes is not None:
        missing = [kind for kind in required if kind not in nodes]
        if missing:
            raise ValueError('Final video pass requires: ' + ', '.join(missing))
    files = upscaler_files(nodes or {})
    upscaler = next((file for file in files if 'minimax' in file.lower() and 'h3' in file.lower()), None)
    if nodes is None:upscaler='minimax_h3_latent_upscaler_3d_conv_v1_bf16.safetensors'
    if not upscaler:
        raise ValueError('Final video pass requires the installed MiniMax H3 latent upscaler.')
    dims = image_dimensions(saved.get('swap_ratio', saved['ratio']), saved['final_megapixels'], minimum=.2)
    caption = graph['136']['inputs']['prompt']
    graph['dc_final_prompt'] = dict(class_type='StringConcatenate', inputs=dict(
        string_a=caption, string_b='Refine the generated video with crisp, natural detail. Preserve its subjects, object geometry, setting, motion and timing.', delimiter='\n'))
    graph['dc_final_upscale'] = dict(class_type='MinimaxH3LatentUpscaler3D', inputs={
        'latent':['160',0], 'model_name':upscaler, 'mode':'target dimensions',
        'mode.width':dims['width'], 'mode.height':dims['height'], 'align':32,
        'enable_temporal_chunking':True, 'force_unload':True, 'device':'cuda', 'precision':'fp16'})
    graph['dc_final_latent'] = dict(class_type='LTXVConcatAVLatent', inputs=dict(
        video_latent=['dc_final_upscale',0], audio_latent=['160',1]))
    conditioning = {key:value for key,value in graph['136']['inputs'].items()
                    if not key.startswith(('ref_videos.', 'ref_video_audios.', 'ref_audios.'))}
    conditioning.update(**dims, prompt=['dc_final_prompt',0])
    graph['dc_final_conditioning'] = dict(class_type='MiniMaxH3ReferenceToVideo', inputs=conditioning)
    # Anchor the completed draft, so refinement follows the replacements already made.
    graph['dc_final_guide_size'] = dict(class_type='ImageScale', inputs=dict(
        image=['122',0], upscale_method='lanczos', width=dims['width'], height=dims['height'], crop='disabled'))
    graph['dc_final_guide'] = dict(class_type='MiniMaxH3AddGuide', inputs=dict(
        positive=['dc_final_conditioning',0], latent=['dc_final_latent',0], frame_idx=0,
        vae=['119',0], audio_vae=['120',0], image=['dc_final_guide_size',0], audio=['121',0]))
    graph['dc_final_guider'] = dict(class_type='BasicGuider', inputs=dict(
        model=['142',0], conditioning=['dc_final_guide',0]))
    graph['dc_final_sigmas'] = dict(class_type='ManualSigmas', inputs=dict(sigmas='0.9035, 0.6316, 0.3158, 0.0000'))
    graph['dc_final_noise'] = dict(class_type='RandomNoise', inputs=dict(noise_seed=saved['seed']))
    graph['dc_final_sampler'] = dict(class_type='SamplerCustomAdvanced', inputs=dict(
        noise=['dc_final_noise',0], guider=['dc_final_guider',0], sampler=['123',0],
        sigmas=['dc_final_sigmas',0], latent_image=['dc_final_latent',0]))
    graph['dc_final_separate'] = dict(class_type='LTXVSeparateAVLatent', inputs=dict(av_latent=['dc_final_sampler',0]))
    graph['dc_final_decode'] = dict(class_type='VAEDecode', inputs=dict(samples=['dc_final_separate',0], vae=['119',0]))
    graph['dc_final_audio'] = dict(class_type='VAEDecodeAudio', inputs=dict(samples=['dc_final_separate',1], vae=['120',0]))
    graph['130']['inputs'].update(images=['dc_final_decode',0], audio=['dc_final_audio',0])
    graph['dc_final_sampler']['_meta'] = dict(title='Final · Refining video')
