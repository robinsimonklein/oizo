# Oizo identification model

`birds.onnx` is an ONNX conversion of the **convnext_v2_tiny_eu-common** model (256 px, 707 bird species of Europe)
from the [Birder](https://github.com/birder-project/birder) project, distributed under the
[Apache 2.0 license](https://www.apache.org/licenses/LICENSE-2.0).

- Original weights: <https://huggingface.co/birder-project/convnext_v2_tiny_eu-common>
- Conversion: `scripts/model/export.py` in the Oizo repository, without any change to the weights.
- The outputs of the conversion were checked against the original PyTorch model (maximum difference around 1e-5).

Thanks to the Birder team for the model, and to [YA-WAMF](https://github.com/Jellman86/YetAnother-WhosAtMyFeeder) for
showing the way.
