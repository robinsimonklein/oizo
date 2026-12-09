import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { useRuntimeConfig } from 'nitro/runtime-config';
import * as ort from 'onnxruntime-node';
import sharp from 'sharp';
import { dataDir, modelsDir } from './dirs';
import { TranslatedError } from './i18n';
import { bestClass } from './prediction';

// Birder `convnext_v2_tiny_eu-common256px`: input size and normalization published with the model.
const SIZE = 256;
const MEAN = [0.5191, 0.5306, 0.4877];
const STD = [0.2316, 0.2304, 0.2588];

/**
 * `NUXT_MODEL_PATH` if given, otherwise `models/birds.onnx` in the cache folder (see `dirs.ts`), otherwise the old
 * location in the data volume (migrated at startup), otherwise the one shipped with the application (`models/` of the
 * Docker image).
 */
export const modelPath = () => {
  const { modelPath } = useRuntimeConfig();
  if (modelPath) return String(modelPath);

  const candidates = [
    join(modelsDir(), 'birds.onnx'),
    join(dataDir(), 'models', 'birds.onnx'),
    join(process.cwd(), 'models', 'birds.onnx'),
  ];
  return candidates.find(path => existsSync(path)) ?? candidates[0]!;
};

export const hasModel = () => existsSync(modelPath());

let session: Promise<ort.InferenceSession> | undefined;

const loadSession = () =>
  (session ??= ort.InferenceSession.create(modelPath()).catch(error => {
    session = undefined;
    throw error;
  }));

/** Where to put an imported or downloaded model: in the cache folder. */
export const uploadedModelPath = () => join(modelsDir(), 'birds.onnx');

/**
 * Checks that a file is a usable model: it loads, and gives a probability for each known species. Then the next
 * classification reloads it.
 */
export const checkModel = async (path: string, classes: number) => {
  const candidate = await ort.InferenceSession.create(path);
  try {
    const { output } = await candidate.run({
      [candidate.inputNames[0]!]: new ort.Tensor('float32', new Float32Array(3 * SIZE * SIZE), [1, 3, SIZE, SIZE]),
    });
    if (output?.data.length !== classes) {
      throw new TranslatedError('errors.modelClasses', { count: output?.data.length ?? 0, expected: classes });
    }
  } finally {
    await candidate.release();
  }
};

export const resetModel = () => {
  session = undefined;
};

// Square image stretched to the model's size, channels split then normalized.
const toTensor = async (image: Buffer) => {
  const pixels = await sharp(image)
    .resize(SIZE, SIZE, { fit: 'fill', kernel: 'cubic' })
    .removeAlpha()
    .toColourspace('srgb')
    .raw()
    .toBuffer();

  const area = SIZE * SIZE;
  const data = new Float32Array(3 * area);
  for (let i = 0; i < area; i++) {
    for (let channel = 0; channel < 3; channel++) {
      data[channel * area + i] = (pixels[i * 3 + channel]! / 255 - MEAN[channel]!) / STD[channel]!;
    }
  }
  return new ort.Tensor('float32', data, [1, 3, SIZE, SIZE]);
};

/** The most probable allowed species for a cropped bird image, and its probability. */
export const classifyBird = async (image: Buffer, allowed?: number[]) => {
  const model = await loadSession();
  // The input is called `image` in our conversion and `input` in other exports: we take the only one there is.
  const { output } = await model.run({ [model.inputNames[0]!]: await toTensor(image) });

  return bestClass(output!.data as Float32Array, allowed);
};
