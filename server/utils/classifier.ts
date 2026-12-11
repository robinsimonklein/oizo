import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { useRuntimeConfig } from 'nitro/runtime-config';
import * as ort from 'onnxruntime-node';
import sharp from 'sharp';
import { dataDir, modelsDir } from './dirs';
import { TranslatedError } from './i18n';
import type { ModelTier } from '../../shared/utils/model';
import { defaultSpec, type ModelSpec, modelSpec, selectedTier } from './model-catalog';
import { topClasses } from './prediction';

// ONNX Runtime sends usage telemetry to Microsoft (and keeps a device identifier) unless told not to: nothing of the
// sort leaves a feeder. It reads the variable when it starts, at the first model loaded, so after this module is.
// Setting it to 0 turns telemetry back on.
process.env.ORT_DISABLE_TELEMETRY ??= '1';

/**
 * `OIZO_MODEL_PATH` if given (for the chosen model), otherwise the file of the model in the cache folder (see
 * `dirs.ts`): `birds.onnx` for the default model, `birds-<tier>.onnx` for the others. The default one may also be in the
 * old location in the data volume (migrated at startup), or shipped with the application (`models/` of the Docker
 * image).
 */
export const modelFile = (tier: ModelTier) => (tier === 'default' ? 'birds.onnx' : `birds-${tier}.onnx`);

export const modelPath = (tier: ModelTier = selectedTier()) => {
  const { modelPath } = useRuntimeConfig();
  if (modelPath) return String(modelPath);

  const candidates = [join(modelsDir(), modelFile(tier))];
  if (tier === 'default') {
    candidates.push(join(dataDir(), 'models', 'birds.onnx'), join(process.cwd(), 'models', 'birds.onnx'));
  }
  return candidates.find(path => existsSync(path)) ?? candidates[0]!;
};

export const hasModel = (tier: ModelTier = selectedTier()) => existsSync(modelPath(tier));

// One session per model, loaded when first used.
const sessions = new Map<string, Promise<ort.InferenceSession>>();

const loadSession = (tier: ModelTier) => {
  const path = modelPath(tier);
  const key = `${tier}:${path}`;
  let session = sessions.get(key);
  if (!session) {
    session = ort.InferenceSession.create(path).catch(error => {
      sessions.delete(key);
      throw error;
    });
    sessions.set(key, session);
  }
  return session;
};

/** Where to put an imported or downloaded model: in the cache folder. */
export const uploadedModelPath = (tier: ModelTier = selectedTier()) => join(modelsDir(), modelFile(tier));

/**
 * Checks that a file is a usable model: it loads, and gives a probability for each known species. Then the next
 * classification reloads it.
 */
export const checkModel = async (path: string, classes: number, size = defaultSpec().input) => {
  const candidate = await ort.InferenceSession.create(path);
  try {
    const { output } = await candidate.run({
      [candidate.inputNames[0]!]: new ort.Tensor('float32', new Float32Array(3 * size * size), [1, 3, size, size]),
    });
    if (output?.data.length !== classes) {
      throw new TranslatedError('errors.modelClasses', { count: output?.data.length ?? 0, expected: classes });
    }
  } finally {
    await candidate.release();
  }
};

export const resetModel = () => {
  sessions.clear();
};

// Square image stretched to the model's size, channels split then normalized.
const toTensor = async (image: Buffer, { input: SIZE, mean: MEAN, std: STD }: ModelSpec) => {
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

/** The most probable allowed species for a cropped bird image, best first, with their probabilities. */
export const classifyBird = async (image: Buffer, allowed?: number[]) => {
  const tier = selectedTier();
  const spec = modelSpec(tier) ?? defaultSpec();
  const model = await loadSession(tier);
  // The input is called `image` in our conversion and `input` in other exports: we take the only one there is.
  const { output } = await model.run({ [model.inputNames[0]!]: await toTensor(image, spec) });

  return topClasses(output!.data as Float32Array, allowed, 3);
};
