import { createHash } from 'node:crypto';
import { createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream } from 'node:stream/web';
import { MODEL_IMPORTED, type ModelDownload, type ModelId, type ModelState } from '../../shared/utils/model';
import type { Translate } from '../../shared/utils/locale';
import { checkModel, modelPath, resetModel, uploadedModelPath } from './classifier';
import { modelChanged } from './events';
import { errorMessage, TranslatedError, translator } from './i18n';
import { MODEL_CATALOG, modelSpec, selectedModel } from './model-catalog';
import { modelClasses } from './model-classes';
import { recommendedRegion } from './model-region';

/**
 * The identification models are downloaded from the administration: they are too heavy for the Docker image built
 * from the repository. `models.json` says where to find each one and its checksum; each time a new model is published,
 * this file changes and the administration offers the update.
 */

// The failure is kept as an error, to be written in the language of whoever asks.
type Progress =
  | { status: 'idle' }
  | { status: 'downloading'; model: ModelId; received: number; total: number }
  | { status: 'failed'; model: ModelId; error: unknown };

/** A download says how far it is this often, to the browsers that follow it. */
export const PROGRESS_EVENT_MS = 1000;

let download: Progress = { status: 'idle' };
const setDownload = (progress: Progress) => {
  download = progress;
  modelChanged();
};
export const modelDownload = (t: Translate = translator()): ModelDownload =>
  download.status === 'failed' ? { ...download, error: errorMessage(download.error, t) } : download;

// Next to the model, its version, to know whether it is up to date.
const versionPath = (id: ModelId) => uploadedModelPath(id).replace(/\.onnx$/, '.json');

/** The installed version: the downloaded one, `MODEL_IMPORTED` for a file dropped by hand, null without a model. */
export const installedModelVersion = (id: ModelId = selectedModel()) => {
  if (!existsSync(modelPath(id))) return null;
  try {
    return (JSON.parse(readFileSync(versionPath(id), 'utf8')) as { version: string }).version;
  } catch {
    return MODEL_IMPORTED;
  }
};

export const recordModelVersion = (id: ModelId, version: string | null) => {
  if (version) writeFileSync(versionPath(id), JSON.stringify({ version }));
  else rmSync(versionPath(id), { force: true });
};

/** The state of every published model, for the administration. */
export const modelState = (t: Translate = translator()): ModelState => ({
  selected: selectedModel(),
  recommended: recommendedRegion(),
  models: MODEL_CATALOG.map(({ id, region, tier, name, size, version }) => {
    const installed = installedModelVersion(id);
    return { id, region, tier, name, size, installed, upToDate: installed === version, removable: !removalBlocker(id) };
  }),
  download: modelDownload(t),
});

const installedCount = () => MODEL_CATALOG.filter(({ id }) => installedModelVersion(id)).length;

/** Why a model cannot be uninstalled (the translation key of the reason), undefined when it can. */
export const removalBlocker = (id: ModelId) => {
  if (!modelSpec(id)) return 'errors.modelUnknown';
  if (!installedModelVersion(id)) return 'errors.modelNotInstalled';
  // A file kept elsewhere (OIZO_MODEL_PATH, shipped with the image) is not ours to delete.
  if (!existsSync(uploadedModelPath(id))) return 'errors.modelNotRemovable';
  if (id === selectedModel()) return 'errors.modelActive';
  if (installedCount() <= 1) return 'errors.modelLast';
  if (download.status === 'downloading' && download.model === id) return 'errors.modelDownloading';
  return undefined;
};

/** Deletes an installed model and its recorded version; the chosen one and the last installed one are kept. */
export const uninstallModel = (id: ModelId) => {
  const blocker = removalBlocker(id);
  if (blocker) throw new TranslatedError(blocker);
  rmSync(uploadedModelPath(id), { force: true });
  recordModelVersion(id, null);
  resetModel();
};

/** Starts the download in the background; the administration follows its progress. One at a time. */
export const startModelDownload = (id: ModelId = selectedModel()) => {
  const spec = modelSpec(id);
  if (!spec || download.status === 'downloading') return;
  setDownload({ status: 'downloading', model: id, received: 0, total: spec.size });
  downloadModel(id).then(
    () => setDownload({ status: 'idle' }),
    (error: unknown) => setDownload({ status: 'failed', model: id, error }),
  );
};

/**
 * Downloads a published file next to `target`, checks its SHA-256 then runs `check` on it, and only then puts it in
 * place: a failed or interrupted download leaves nothing behind. `received` is told each chunk's size; it says the
 * progress to the browsers at most every `PROGRESS_EVENT_MS`.
 */
export const downloadVerified = async (
  { url, sha256 }: { url: string; sha256: string },
  target: string,
  received: (_bytes: number) => void,
  check: (_path: string) => Promise<void>,
) => {
  const temporary = `${target}.download`;
  mkdirSync(dirname(target), { recursive: true });

  try {
    // Zenodo refuses Node's own User-Agent ("node"): the application says who it is.
    const response = await fetch(url, {
      redirect: 'follow',
      headers: { 'user-agent': 'oizo/1.0 (self-hosted bird feeder application)' },
      signal: AbortSignal.timeout(30 * 60_000),
    });
    if (!response.ok || !response.body) throw new TranslatedError('errors.modelServer', { status: response.status });

    const hash = createHash('sha256');
    let said = Date.now();
    const progress = new Transform({
      transform(chunk: Buffer, _encoding, callback) {
        hash.update(chunk);
        received(chunk.length);
        if (Date.now() - said >= PROGRESS_EVENT_MS) {
          said = Date.now();
          modelChanged();
        }
        callback(null, chunk);
      },
    });
    await pipeline(Readable.fromWeb(response.body as ReadableStream), progress, createWriteStream(temporary));

    if (hash.digest('hex') !== sha256) throw new TranslatedError('errors.modelChecksum');
    await check(temporary);
  } catch (error) {
    rmSync(temporary, { force: true });
    throw error;
  }

  renameSync(temporary, target);
};

const downloadModel = async (id: ModelId) => {
  const spec = modelSpec(id)!;
  await downloadVerified(
    spec,
    uploadedModelPath(id),
    bytes => {
      if (download.status === 'downloading') download.received += bytes;
    },
    path => checkModel(path, modelClasses(spec.region).length, spec.input),
  );
  recordModelVersion(id, spec.version);
  resetModel();
};
