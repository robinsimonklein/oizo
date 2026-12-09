import { createWriteStream, mkdirSync, renameSync, rmSync } from 'node:fs';
import { dirname } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream } from 'node:stream/web';
import { defineHandler } from 'nitro/h3';
import species from '../database/species.json';
import { checkModel, resetModel, uploadedModelPath } from '../utils/classifier';
import { selectedTier, modelSpec } from '../utils/model-catalog';
import { recordModelVersion } from '../utils/model-download';

/**
 * Imports the identification model (`birds.onnx`, ~110 MB) into the volume, from the administration. The file is
 * written separately, checked, then replaces the old one.
 */
export default defineHandler(async event => {
  await requireAdmin(event);

  const body = event.req.body;
  if (!body) throw httpError(event, 400, 'errors.fileMissing');

  // A file imported by hand replaces the chosen model: it must have the input size of this model.
  const tier = selectedTier();
  const target = uploadedModelPath(tier);
  const temporary = `${target}.import`;
  mkdirSync(dirname(target), { recursive: true });

  try {
    await pipeline(Readable.fromWeb(body as ReadableStream), createWriteStream(temporary));
    await checkModel(temporary, species.length, modelSpec(tier)?.input);
  } catch (error) {
    rmSync(temporary, { force: true });
    throw httpError(event, 400, 'errors.modelRejected', { message: errorMessage(error, translatorFor(event)) });
  }

  renameSync(temporary, target);
  recordModelVersion(tier, null);
  resetModel();
  return { ok: true };
});
