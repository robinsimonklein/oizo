# Exports Birder weights to ONNX and checks the result. Inputs: /dl (.pt weights), /classes.json (the application's
# classes for this model's region, server/database/classes/), /models.json (the manifest), the MODEL environment variable
# (light, default, accurate, world or world-accurate), /ref (optional: a reference model to compare with). Outputs:
# /out/<file>.onnx (birds.onnx, birds-light.onnx, birds-world.onnx...) and its report, /out/<file>.report.json. Each
# model has its own files: several models go into one release. See README.md.
# Unlike convert.py and world.py, it does not touch the class lists: they are versioned with the application.
import copy, hashlib, json, os, sys
import numpy as np, onnx, onnxruntime, torch
from birder.common import fs_ops

MODEL = os.environ.get('MODEL', 'default')
SPEC = json.load(open('/models.json'))[MODEL]
SIZE = SPEC['size']
OUT = '/out/birds.onnx' if MODEL == 'default' else f'/out/birds-{MODEL}.onnx'
REPORT = OUT.removesuffix('.onnx') + '.report.json'

WEIGHTS = f"/dl/{SPEC['file']}"
net, info = fs_ops.load_model(torch.device('cpu'), SPEC['network'], path=WEIGHTS, inference=True, **SPEC.get('options', {}))
net.eval()
classes = [name for name, _ in sorted(info.class_to_idx.items(), key=lambda i: i[1])]

# A model trained on more than birds (iNaturalist 2021: plants, insects...) only keeps the outputs of the birds, which
# follow one another: its last layer is cut down to them, the weights themselves unchanged.
if 'outputs' in SPEC:
    first, last = SPEC['outputs']
    classes = classes[first:last]
    head = net.classifier
    birds = torch.nn.Linear(head.in_features, last - first)
    with torch.no_grad():
        birds.weight.copy_(head.weight[first:last])
        birds.bias.copy_(head.bias[first:last])
    full, net = net, copy.deepcopy(net)
    net.classifier = birds
    net.eval()

# The model's classes must be the application's, in the same order.
expected = [entry['class'] for entry in json.load(open('/classes.json'))]
if classes != expected:
    sys.exit(f'the classes of the model do not match classes.json ({len(classes)} against {len(expected)})')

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
    if 'outputs' in SPEC:
        # Cutting the last layer down gives the same outputs as the full model's, for these classes.
        cut = max(float(np.abs(full(torch.from_numpy(i))[:, first:last].numpy() - e).max()) for i, e in zip(inputs, expected_out))
        if cut > 1e-5:
            sys.exit(f'the cut model differs from the full one ({cut})')
report = {
    'model': MODEL,
    'file': os.path.basename(OUT),
    # The weights it comes from: a release holds several models, its notes cannot name them all.
    'weights': {'repo': SPEC['repo'], 'file': SPEC['file'], 'revision': SPEC['revision']},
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
json.dump(report, open(REPORT, 'w'), indent=1)
print(json.dumps(report, indent=1))
if report['max_diff_torch'] > 1e-4 or report.get('max_diff_reference', 0) > 1e-3 or report.get('same_top1_as_reference') is False:
    sys.exit('the outputs differ too much')
