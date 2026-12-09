# Identification model

Produces `birds.onnx` and `species.json` (one entry per class of the model, with IOC names). Only needs to be redone to
change the model or the list of names. The weights are not versioned.

In an empty folder, with `dl/`, `ioc/` and `out/`:

- `dl/convnext_v2_tiny_eu-common256px.pt`: <https://huggingface.co/birder-project/convnext_v2_tiny_eu-common> (114 MB)
- `ioc/ioc-multilingue-15.2.xlsx`: "Multiling IOC 15.2" at <https://worldbirdnames.org/ioc-lists/master-list-2/>

```bash
docker build -t oizo-convert /path/to/scripts/model
```

```bash
docker run --rm --network none -v ./dl:/dl:ro -v ./ioc:/ioc:ro -v ./out:/out -v /path/to/scripts/model:/s:ro oizo-convert python /s/convert.py
```

Then copy `out/birds.onnx` into `.data/models/` and `out/species.json` into `server/database/`. The conversion runs
without a network: the `.pt` is a serialized Python file, only opened in this container.

## Producing the published models

Three models are offered by the administration, all on the same 707 species: `light` (regnet_y_1_6g), `default`
(convnext_v2_tiny, 256 px) and `accurate` (rope_vit_reg4_b14, 336 px). They are listed in `scripts/model/models.json`
(Birder repository, file, network, input size, pinned Hugging Face revision and SHA-256 of the weights).

Each one is produced by the **Model** GitHub workflow (`.github/workflows/model.yml`), run by hand with the model and the
release tag name (e.g. `models-birds-v1`; several models can go into the same release). It fetches the weights at the
pinned revision (checksum verified), exports them to ONNX in the `scripts/model/` image (pinned versions) with
`export.py`, checks that the classes are those of `server/database/species.json` and that the outputs match PyTorch's,
then publishes the `.onnx`, its SHA-256, a report and `NOTICE.md` (Apache 2.0) in the release. The export is
reproducible: two runs give the same file, byte for byte.

To publish a model: run the workflow, then copy the address, checksum, size, input size, mean and standard deviation
(from the weights' normalization) into `server/database/models.json`; the administration then offers the download or the
update. A model absent from that catalog is not offered (not to be confused with `scripts/model/models.json`, the build manifest of the weights). To test locally, see the header of `export.py` (`docker run`
with `MODEL_TIER`, `/dl`, `/out`, `/models.json` and `/species.json`).

Releases of a private repository cannot be downloaded without authentication: the repository must be public for other
installations to fetch the models.
