# Throwaway image used only to convert the model. Pinned versions: the ONNX export depends on them.
FROM python:3.12-slim
RUN pip install --no-cache-dir torch==2.15.0 torchvision==0.29.2 --index-url https://download.pytorch.org/whl/cpu
RUN pip install --no-cache-dir birder==0.8.4 onnx==1.23.2 onnxruntime==1.32.0 onnxscript==0.7.2 numpy==2.5.4 openpyxl==3.1.5
