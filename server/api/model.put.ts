import { createWriteStream, mkdirSync, renameSync, rmSync } from 'node:fs';
import { dirname } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream } from 'node:stream/web';
import { defineHandler } from 'nitro/h3';
import { checkModel, resetModel, uploadedModelPath } from '../utils/classifier';
import { selectedSpec } from '../utils/model-catalog';
import { modelClasses } from '../utils/model-classes';
import { recordModelVersion } from '../utils/model-download';

/**
 * Imports the chosen identification model (`birds-<id>.onnx`, 44 to 356 MB) into the cache folder, from the
 * administration. The file is written separately, checked, then replaces the old one.
 */
export default defineHandler(async event => {
  await requireAdmin(event);

  const body = event.req.body;
  if (!body) throw httpError(event, 400, 'errors.fileMissing');

  // A file imported by hand replaces the chosen model: it must have the input size and the classes of this model.
  const spec = selectedSpec();
  const target = uploadedModelPath(spec.id);
  const temporary = `${target}.import`;
  mkdirSync(dirname(target), { recursive: true });

  try {
    await pipeline(Readable.fromWeb(body as ReadableStream), createWriteStream(temporary));
    await checkModel(temporary, modelClasses(spec.region).length, spec.input);
  } catch (error) {
    rmSync(temporary, { force: true });
    throw httpError(event, 400, 'errors.modelRejected', { message: errorMessage(error, translatorFor(event)) });
  }

  renameSync(temporary, target);
  recordModelVersion(spec.id, null);
  resetModel();
  return { ok: true };
});
