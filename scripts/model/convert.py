# Converts the Birder model to ONNX and matches its 707 classes with the IOC list (Latin, French, German, Spanish names).
# Inputs: /dl (.pt model) and /ioc (multilingual list). Outputs: /out (birds-europe.onnx, europe.json: the classes, species.json:
# the European species of the reference, which world.py then completes). See README.md.
import json, re, unicodedata
import numpy as np, openpyxl, torch, onnxruntime
from birder.common import fs_ops

net, info = fs_ops.load_model(torch.device('cpu'), 'convnext_v2_tiny', path='/dl/convnext_v2_tiny_eu-common256px.pt', inference=True)
net.eval()
x = torch.randn(1, 3, 256, 256)
with torch.no_grad():
    y = net(x)
print('sortie', tuple(y.shape), 'somme', float(y.sum()), 'min', float(y.min()))
torch.onnx.export(net, x, '/out/birds-europe.onnx', input_names=['image'], output_names=['output'],
                  dynamic_axes={'image': {0: 'batch'}, 'output': {0: 'batch'}}, opset_version=18, dynamo=False)
session = onnxruntime.InferenceSession('/out/birds-europe.onnx')
print('écart torch/onnx', float(np.abs(session.run(None, {'image': x.numpy()})[0] - y.numpy()).max()))

key = lambda s: re.sub(r'[^a-z]', '', unicodedata.normalize('NFKD', s).lower().replace('gray', 'grey'))
rows = openpyxl.load_workbook('/ioc/ioc-multilingue-15.2.xlsx', read_only=True)['List'].iter_rows(values_only=True)
head = next(rows)
sci, en, fr = head.index('IOC_15.2'), head.index('English'), head.index('French')
de, es = head.index('German'), head.index('Spanish')
data = [r for r in rows if r[en]]
ioc = {key(r[en]): r for r in data}
by_sci = {r[sci]: r for r in data}
# Names the model spells differently from the IOC 15.2 list: we go through the Latin name.
ALIASES = {
    'Asian crimson-winged finch': ['Rhodopechys sanguineus'], 'Barn owl': ['Tyto alba'], 'Brant': ['Branta bernicla'],
    'Buff-bellied pipit': ['Anthus rubescens'], 'Cattle egret': ['Ardea ibis', 'Bubulcus ibis'],
    'Common chaffinch': ['Fringilla coelebs'], 'Common house martin': ['Delichon urbicum'],
    'Common raven': ['Corvus corax'], 'Common redpoll': ['Acanthis flammea'], 'Arctic redpoll': ['Acanthis hornemanni'],
    'Eurasian hoopoe': ['Upupa epops'], 'Feral pigeon': ['Columba livia'], 'Rock pigeon': ['Columba livia'],
    'Great bittern': ['Botaurus stellaris'], 'Houbara bustard': ['Chlamydotis undulata'],
    'MacQueens bustard': ['Chlamydotis macqueenii'], 'Northern goshawk': ['Astur gentilis', 'Accipiter gentilis'],
    'Red-rumped swallow': ['Cecropis rufula', 'Cecropis daurica'],
    'Rock martin': ['Ptyonoprogne obsoleta', 'Ptyonoprogne fuligula'], 'Rock pipit': ['Anthus petrosus'],
    'Spotted nutcracker': ['Nucifraga caryocatactes'], 'White-winged redstart': ['Phoenicurus erythrogastrus'],
}
MANUAL = {
    'Arctic redpoll': ('Acanthis hornemanni', 'Sizerin blanchâtre', 'Polarbirkenzeisig', 'Pardillo ártico'),
    'Unknown': (None, None, None, None),
}
# The list has no German or Spanish name for these.
GAPS = {
    'Red-rumped swallow': ('Rötelschwalbe', 'Golondrina dáurica'),
    'Tibetan sand plover': ('Tibetregenpfeifer', 'Chorlitejo tibetano'),
}

species, missing = [], []
for name, index in sorted(info.class_to_idx.items(), key=lambda i: i[1]):
    row = ioc.get(key(name)) or next((by_sci[a] for a in ALIASES.get(name, []) if a in by_sci), None)
    latin, french, german, spanish = (row[sci], row[fr], row[de], row[es]) if row else MANUAL.get(name, (None,) * 4)
    german, spanish = GAPS.get(name, (german, spanish))
    # The model tells the feral pigeon apart from the wild rock dove, which the list names the same.
    if name == 'Feral pigeon':
        french, german, spanish = 'Pigeon biset domestique', 'Stadttaube', 'Paloma doméstica'
    if not french:
        missing.append(name)
    species.append({'en': name, 'scientific': latin, 'fr': french, 'de': german, 'es': spanish})
# One entry per class; "Unknown" is a class of the model, not a species.
classes = [{'class': name, 'species': name if entry['fr'] else None} for name, entry in zip((s['en'] for s in species), species)]
json.dump(classes, open('/out/europe.json', 'w'), ensure_ascii=False, indent=2)
json.dump([s for s in species if s['fr']], open('/out/species.json', 'w'), ensure_ascii=False, indent=2)
print('normalisation', info.rgb_stats)
print(len(species), 'espèces,', len(missing), 'sans correspondance IOC')
print(missing)
