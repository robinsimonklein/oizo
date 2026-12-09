# Oizo identification models

The `.onnx` files of this release are ONNX conversions of Birder models trained on 707 bird species of Europe
(Collins bird guide list). Birder is the [Birder](https://github.com/birder-project/birder) project, distributed under
the [Apache 2.0 license](https://www.apache.org/licenses/LICENSE-2.0).

- `birds.onnx`: **convnext_v2_tiny_eu-common** (256 px): <https://huggingface.co/birder-project/convnext_v2_tiny_eu-common>
- `birds-light.onnx`: **regnet_y_1_6g_eu-common** (256 px): <https://huggingface.co/birder-project/regnet_y_1_6g_eu-common>
- `birds-accurate.onnx`: **rope_vit_reg4_b14_capi-intermediate-eu-common** (336 px):
  <https://huggingface.co/birder-project/rope_vit_reg4_b14_capi-intermediate-eu-common>

- Conversion: `scripts/model/export.py` in the Oizo repository, without any change to the weights.
- The outputs of the conversion were checked against the original PyTorch models.

Thanks to the Birder team for the models, and to [YA-WAMF](https://github.com/Jellman86/YetAnother-WhosAtMyFeeder) for
showing the way.
