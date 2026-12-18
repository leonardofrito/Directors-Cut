"""Optional ReCaVSR video upscale, separate from H3 sampling."""
import math

MODEL = 'transformer_int8_convrot.safetensors'
MODEL_ID = 'recavsr-int8'
REQUIRED = ('ReCaVSRLoader', 'ReCaVSRUpscale', 'LoadVideo', 'SaveVideo')


def files(nodes):
    field = nodes.get('ReCaVSRLoader', {}).get('input', {}).get('required', {}).get('transformer', [[]])
    return field[0] if isinstance(field[0],list) else field[1].get('options',[]) if len(field)>1 else []


def availability(nodes, devices):
    cuda = next((d for d in devices if d.get('type') == 'cuda' and
                 'amd' not in d.get('name', '').lower() and 'radeon' not in d.get('name', '').lower()), None)
    missing = [kind for kind in REQUIRED if kind not in nodes]
    missing += [name for name in (MODEL, 'prompt.safetensors', 'flashdecoder.safetensors') if name not in files(nodes)]
    return dict(ready=bool(cuda) and not missing, supported=bool(cuda), missing=missing,
                gpu=cuda.get('name', '') if cuda else '')


def scale(value):
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value) or value not in (1.5, 2, 4):
        raise ValueError('Choose ReCaVSR 1.5×, 2× or 4×.')
    return float(value)


def build_graph(source, prefix, multiplier=2):
    return {
        'vsr_load': dict(class_type='LoadVideo', inputs=dict(file=source)),
        'vsr_model': dict(class_type='ReCaVSRLoader', inputs=dict(transformer=MODEL)),
        'vsr_upscale': dict(class_type='ReCaVSRUpscale', inputs=dict(
            model=['vsr_model', 0], video=['vsr_load', 0], scale=scale(multiplier),
            color_fix='none', seed=42, decoder='flashdecoder', kernels='exact',
            kv_offload=False, encoder='auto', fps=24)),
        'vsr_save': dict(class_type='SaveVideo', inputs={
            'video': ['vsr_upscale', 0], 'filename_prefix': prefix,
            'format': 'mp4', 'format.codec': 'h264'}),
    }
