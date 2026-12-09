# Exports Birder weights to ONNX and checks the result. Inputs: /dl (.pt weights), /species.json (the application's
# classes), /models.json (the manifest), the MODEL_TIER environment variable (light, default or accurate), /ref (optional:
# a reference model to compare with). Outputs: /out/<file>.onnx (birds.onnx, birds-light.onnx...) and /out/report.json.
# See README.md. Unlike convert.py, it does not touch species.json: it is versioned with the application.
import hashlib, json, os, sys
import numpy as np, onnx, onnxruntime, torch
from birder.common import fs_ops

TIER = os.environ.get('MODEL_TIER', 'default')
SPEC = json.load(open('/models.json'))[TIER]
SIZE = SPEC['size']
OUT = '/out/birds.onnx' if TIER == 'default' else f'/out/birds-{TIER}.onnx'

WEIGHTS = f"/dl/{SPEC['file']}"
net, info = fs_ops.load_model(torch.device('cpu'), SPEC['network'], path=WEIGHTS, inference=True, **SPEC.get('options', {}))
net.eval()

# The model's classes must be the application's, in the same order.
classes = [name for name, _ in sorted(info.class_to_idx.items(), key=lambda i: i[1])]
expected = [s['en'] for s in json.load(open('/species.json'))]
if classes != expected:
    sys.exit(f'les classes du modèle ne correspondent pas à species.json ({len(classes)} contre {len(expected)})')

torch.manual_seed(0)
x = torch.randn(1, 3, SIZE, SIZE)
torch.onnx.export(net, x, OUT, input_names=['image'], output_names=['output'],
                  dynamic_axes={'image': {0: 'batch'}, 'output': {0: 'batch'}}, opset_version=18, dynamo=False)
onnx.checker.check_model(OUT)

# Check inputs: noise, plain image, gradient. Torch is the referee, the reference model a point of comparison.
rng = np.random.default_rng(0)
gradient = np.broadcast_to(np.linspace(-2, 2, SIZE, dtype=np.float32), (1, 3, SIZE, SIZE))
inputs = [rng.standard_normal((n, 3, SIZE, SIZE)).astype(np.float32) for n in (1, 4)]
inputs += [np.full((1, 3, SIZE, SIZE), 0.5, dtype=np.float32), np.ascontiguousarray(gradient)]

def run(path, name):
    session = onnxruntime.InferenceSession(path, providers=['CPUExecutionProvider'])
    return [session.run(None, {name: i})[0] for i in inputs]

ours = run(OUT, 'image')
with torch.no_grad():
    expected_out = [net(torch.from_numpy(i)).numpy() for i in inputs]
report = {
    'tier': TIER,
    'file': os.path.basename(OUT),
    'input': SIZE,
    'classes': len(classes),
    'max_diff_torch': max(float(np.abs(a - b).max()) for a, b in zip(ours, expected_out)),
}
try:
    import glob
    ref_path = glob.glob('/ref/*.onnx')[0]
    ref_name = onnxruntime.InferenceSession(ref_path).get_inputs()[0].name
    ref = run(ref_path, ref_name)
    report['max_diff_reference'] = max(float(np.abs(a - b).max()) for a, b in zip(ours, ref))
    report['same_top1_as_reference'] = all((a.argmax(1) == b.argmax(1)).all() for a, b in zip(ours, ref))
except IndexError:
    pass

h = hashlib.sha256(open(OUT, 'rb').read())
report['sha256'] = h.hexdigest()
report['size'] = len(open(OUT, 'rb').read())
json.dump(report, open('/out/report.json', 'w'), indent=1)
print(json.dumps(report, indent=1))
if report['max_diff_torch'] > 1e-4 or report.get('max_diff_reference', 0) > 1e-3 or report.get('same_top1_as_reference') is False:
    sys.exit('écart trop grand')
