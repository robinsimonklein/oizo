# Identification models

The models come in two regions, each with its own list of classes in `server/database/classes/` (one entry per output
of the model, in order: the model's class and its species, `null` for a class that is no species):

- **Europe** (`europe.json`): the Birder classifiers of 707 species of Europe (`eu-common`, Collins bird guide list),
  "Unknown" included.
- **World** (`world.json`): the Birder classifiers of [iNaturalist 2021](https://github.com/visipedia/inat_comp/tree/master/2021)
  (10,000 species), of which only the 1,486 birds are kept: classes 3111 to 4596, which follow one another. Since 2021,
  the IOC list has merged a few of them (Crested caracara, American crow, Common redpoll, Great tit, Western
  flycatcher): their classes give the same species, and the application adds up their probabilities.

`server/database/species.json` is the reference of the species of both regions, with their IOC names (English, Latin,
French, German, Spanish). The English name is the key: the one the classes give, and the sub-label written in Frigate.

## The lists of classes and species

Only needs to be redone to change a model's classes or the list of names. In an empty folder, with `dl/`, `ioc/`,
`inat/` and `out/`:

- `dl/convnext_v2_tiny_eu-common256px.pt`: <https://huggingface.co/birder-project/convnext_v2_tiny_eu-common> (114 MB)
- `ioc/ioc-multilingue-15.2.xlsx`: "Multiling IOC 15.2" at <https://worldbirdnames.org/ioc-lists/master-list-2/>
- `inat/val.json`: the annotations of iNaturalist 2021, `val.json.tar.gz` at
  <https://github.com/visipedia/inat_comp/tree/master/2021> (10 MB, unpacked)

```bash
docker build -t oizo-convert /path/to/scripts/model
```

First the European classes and species, from the Birder model (`convert.py`, which also writes an ONNX file), then the
world classes and the species they add (`world.py`):

```bash
docker run --rm --network none -v ./dl:/dl:ro -v ./ioc:/ioc:ro -v ./out:/out -v /path/to/scripts/model:/s:ro oizo-convert python /s/convert.py
```

```bash
docker run --rm --network none -v ./inat:/inat:ro -v ./ioc:/ioc:ro -v ./out/species.json:/species.json:ro -v ./out:/out -v /path/to/scripts/model:/s:ro oizo-convert python /s/world.py
```

Then copy `out/europe.json` and `out/world.json` into `server/database/classes/` and `out/species.json` into
`server/database/`, and redo the species' GBIF keys and traits (`node scripts/gbif/match.mjs`,
`node scripts/avonet/extract.mjs`). The conversion runs without a network: the `.pt` is a serialized Python file, only
opened in this container.

`world.py` finds each iNaturalist bird in the IOC list by its Latin name, otherwise its English name (a genus changed
since 2021), otherwise through its `ALIASES`; a species of the European models keeps its entry. The English names of the
new species are put in sentence case, like Birder's ("Northern cardinal"), keeping the capitals of people, peoples and
places ("Cooper's hawk", "New Zealand pigeon"): this gives Wikipedia's title for 1,003 of the 1,026 species that have an
article under that name, the others only differing by "grey" and "gray".

## Producing the published models

Five models are offered by the administration: in Europe, `europe-light` (regnet_y_1_6g, 256 px), `europe`
(convnext_v2_tiny, 256 px) and `europe-accurate` (rope_vit_reg4_b14, 336 px); in the world, `world` (hieradet_d_small,
256 px) and `world-accurate` (rope_vit_reg4_b14, 336 px). Each one is `birds-<id>.onnx`. They are listed in `scripts/model/models.json` (classes,
Birder repository, file, network, input size, outputs kept, pinned Hugging Face revision and SHA-256 of the weights).

Each one is produced by the **Model** GitHub workflow (`.github/workflows/model.yml`), run by hand with the model and the
release tag name (several models can go into the same release). The European models were published in
`models-birds-v1` under their names of the time (`birds.onnx`, `birds-light.onnx`, `birds-accurate.onnx`), the world
ones in `models-world-v1`. It fetches the weights at the pinned revision (checksum verified), exports them to ONNX in the
`scripts/model/` image (pinned versions) with `export.py`, cuts the last layer down to the birds for the world models,
checks that the classes are those of `server/database/classes/` and that the outputs match PyTorch's, then publishes in
the release the `.onnx`, its SHA-256 (`<file>.onnx.sha256`, for `sha256sum -c`), its report (`<file>.report.json`: the
Birder weights and their pinned revision, the classes, the difference with PyTorch, the checksum and the size) and
`NOTICE.md` (Apache 2.0). Each model has its own files, so a release can hold several. The export is reproducible on the
workflow's runner: two runs give the same file, byte for byte. A local export on another architecture (an ARM Mac) gives
a file of the same size and the same outputs, but not always the same bytes.

To publish a model: run the workflow, then copy the address, checksum and size (from its report), input size, mean and
standard deviation (from the weights' normalization) into `server/database/models.json`, with its region and tier; the administration then
offers the download or the update. A model absent from that catalog is not offered (not to be confused with
`scripts/model/models.json`, the build manifest of the weights). To test locally, see the header of `export.py`
(`docker run` with `MODEL`, `/dl`, `/out`, `/models.json` and `/classes.json`).

Releases of a private repository cannot be downloaded without authentication: the repository must be public for other
installations to fetch the models.
