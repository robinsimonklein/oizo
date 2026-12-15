# Oizo identification models

The `.onnx` files of these releases are ONNX conversions of models of the [Birder](https://github.com/birder-project/birder)
project, distributed under the [Apache 2.0 license](https://www.apache.org/licenses/LICENSE-2.0).

European models, trained on 707 bird species of Europe (Collins bird guide list). The `models-birds-v1` release names
them `birds.onnx`, `birds-light.onnx` and `birds-accurate.onnx`:

- `birds-europe.onnx`: **convnext_v2_tiny_eu-common** (256 px):
  <https://huggingface.co/birder-project/convnext_v2_tiny_eu-common>
- `birds-europe-light.onnx`: **regnet_y_1_6g_eu-common** (256 px):
  <https://huggingface.co/birder-project/regnet_y_1_6g_eu-common>
- `birds-europe-accurate.onnx`: **rope_vit_reg4_b14_capi-intermediate-eu-common** (336 px):
  <https://huggingface.co/birder-project/rope_vit_reg4_b14_capi-intermediate-eu-common>

World models, trained on the 10,000 species of
[iNaturalist 2021](https://github.com/visipedia/inat_comp/tree/master/2021), of which only the outputs of the 1,486 birds
are kept:

- `birds-world.onnx`: **hieradet_d_small_dino-v2-inat21** (256 px):
  <https://huggingface.co/birder-project/hieradet_d_small_dino-v2-inat21>
- `birds-world-accurate.onnx`: **rope_vit_reg4_b14_capi-inat21** (336 px):
  <https://huggingface.co/birder-project/rope_vit_reg4_b14_capi-inat21>

- Conversion: `scripts/model/export.py` in the Oizo repository. The weights are unchanged; for the world models, the
  last layer is cut down to the rows of the birds.
- The outputs of the conversion were checked against the original PyTorch models.

Thanks to the Birder team for the models, and to [YA-WAMF](https://github.com/Jellman86/YetAnother-WhosAtMyFeeder) for
showing the way.
