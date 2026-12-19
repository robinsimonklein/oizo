# Lists the classes of the world models (the 1,486 birds of iNaturalist 2021) and adds their species to the reference.
# Inputs: /inat/val.json (iNaturalist 2021 annotations), /ioc (multilingual IOC list), /species.json (the reference, with
# the European species). Outputs: /out/world.json (one entry per class, in the model's order) and /out/species.json
# (the reference with the new species at the end). See README.md.
import json, re, unicodedata
import openpyxl

# The birds are the classes 3111 to 4596 of iNaturalist 2021, in a row: export.py keeps only those outputs.
FIRST, LAST = 3111, 4597

key = lambda s: re.sub(r'[^a-z]', '', unicodedata.normalize('NFKD', s).lower().replace('gray', 'grey'))
rows = openpyxl.load_workbook('/ioc/ioc-multilingue-15.2.xlsx', read_only=True)['List'].iter_rows(values_only=True)
head = next(rows)
sci, en, fr, de, es = (head.index(c) for c in ('IOC_15.2', 'English', 'French', 'German', 'Spanish'))
data = [r for r in rows if r[en] and r[sci]]
ioc_by_sci = {r[sci]: r for r in data}
ioc_by_en = {key(r[en]): r for r in data}

# iNaturalist 2021 names that the IOC 15.2 list no longer has, under another genus or merged into another species.
# The others are found by their Latin name, or else their English name (a genus that changed since 2021).
ALIASES = {
    'Accipiter gentilis': 'Astur gentilis',
    'Acanthis cabaret': 'Acanthis flammea',
    'Bubulcus ibis': 'Ardea ibis',
    'Caracara cheriway': 'Caracara plancus',
    'Charadrius mongolus': 'Anarhynchus mongolus',
    'Charadrius obscurus': 'Anarhynchus obscurus',
    'Corvus caurinus': 'Corvus brachyrhynchos',
    'Corvus monedula': 'Coloeus monedula',
    'Empidonax occidentalis': 'Empidonax difficilis',
    'Parus minor': 'Parus major',
    'Sylvia communis': 'Curruca communis',
    'Tetrao tetrix': 'Lyrurus tetrix',
}
# The rock dove of the European models, rather than their feral pigeon: iNaturalist has one class for both.
PREFERRED = {'Columba livia': 'Rock pigeon'}
# A class that covers species the IOC list has split since: the English name of the whole, not of one part.
ENGLISH = {'Setophaga coronata': 'Yellow-rumped warbler', 'Passerella iliaca': 'Fox sparrow'}
# The list has no Spanish name for these.
SPANISH = {'Aphelocoma woodhouseii': 'Chara de Woodhouse', 'Zosterops simplex': 'Anteojitos de Swinhoe'}

# English names in sentence case, like the European models' ("Northern cardinal"): the first word keeps its capital, as
# do people's names ("Cooper's hawk"), peoples ("Lesser Antillean bullfinch") and places ("New Zealand pigeon").
PLACES = {'Barren', 'Holland', 'Island', 'Islands', 'May', 'Zealand'}


def sentence_case(name):
    words = name.split(' ')
    out = [words[0]]
    for i, word in enumerate(words[1:], 1):
        last = i == len(words) - 1
        keep = lambda part: (
            part in PLACES
            or part.endswith(("'s", "s'"))
            or (not last and part[:1].isupper() and re.search(r'(an|ian|ese)$', part))
            or (part == 'Eastern' and words[i - 1] == 'Far')
        )
        out.append('-'.join(part if keep(part) else part.lower() for part in word.split('-')))
    return ' '.join(out)


species = json.load(open('/species.json'))
by_sci = {}
for entry in species:
    by_sci.setdefault(entry['scientific'], entry)
by_sci.update({name: next(s for s in species if s['en'] == en) for name, en in PREFERRED.items()})

categories = sorted(json.load(open('/inat/val.json'))['categories'], key=lambda c: c['id'])
birds = categories[FIRST:LAST]
assert all(c['class'] == 'Aves' for c in birds) and categories[FIRST - 1]['class'] != 'Aves' != categories[LAST]['class']

classes, added = [], []
for c in birds:
    # A species of the European models keeps its entry, even when the IOC list has merged it since (Arctic redpoll).
    entry = by_sci.get(c['name'])
    if not entry:
        row = ioc_by_sci.get(ALIASES.get(c['name'], c['name'])) or ioc_by_en.get(key(c['common_name']))
        if not row:
            raise SystemExit(f"{c['name']} ({c['common_name']}) is not in the IOC list")
        entry = by_sci.get(row[sci])
        if not entry:
            entry = {'en': ENGLISH.get(row[sci], sentence_case(row[en])), 'scientific': row[sci],
                     'fr': row[fr], 'de': row[de], 'es': SPANISH.get(row[sci], row[es])}
            by_sci[row[sci]] = entry
            added.append(entry)
    classes.append({'class': c['image_dir_name'], 'species': entry['en']})

reference = species + added
names = [entry['en'] for entry in reference]
assert len(set(names)) == len(names), 'two species with the same English name'
assert all(entry['fr'] and entry['de'] and entry['es'] for entry in added), 'a name is missing'

json.dump(classes, open('/out/world.json', 'w'), ensure_ascii=False, indent=1)
json.dump(reference, open('/out/species.json', 'w'), ensure_ascii=False, indent=1)
print(len(classes), 'classes,', len({c['species'] for c in classes}), 'species,', len(added), 'new in the reference')
