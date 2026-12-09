import { createHash } from 'node:crypto';
import { createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream } from 'node:stream/web';
import species from '../database/species.json';
import { MODEL_IMPORTED, type ModelDownload, type ModelState, type ModelTier } from '../../shared/utils/model';
import type { Translate } from '../../shared/utils/locale';
import { checkModel, modelPath, resetModel, uploadedModelPath } from './classifier';
import { errorMessage, TranslatedError, translator } from './i18n';
import { MODEL_CATALOG, modelSpec, selectedTier } from './model-catalog';

/**
 * The identification models are downloaded from the administration: they are too heavy for the Docker image built
 * from the repository. `models.json` says where to find each one and its checksum; each time a new model is published,
 * this file changes and the administration offers the update.
 */

// The failure is kept as an error, to be written in the language of whoever asks.
type Progress =
  | { status: 'idle' }
  | { status: 'downloading'; tier: ModelTier; received: number; total: number }
  | { status: 'failed'; tier: ModelTier; error: unknown };

let download: Progress = { status: 'idle' };
export const modelDownload = (t: Translate = translator()): ModelDownload =>
  download.status === 'failed' ? { ...download, error: errorMessage(download.error, t) } : download;

// Next to the model, its version, to know whether it is up to date.
const versionPath = (tier: ModelTier) => uploadedModelPath(tier).replace(/\.onnx$/, '.json');

/** The installed version: the downloaded one, `MODEL_IMPORTED` for a file dropped by hand, null without a model. */
export const installedModelVersion = (tier: ModelTier = selectedTier()) => {
  if (!existsSync(modelPath(tier))) return null;
  try {
    return (JSON.parse(readFileSync(versionPath(tier), 'utf8')) as { version: string }).version;
  } catch {
    return MODEL_IMPORTED;
  }
};

export const recordModelVersion = (tier: ModelTier, version: string | null) => {
  if (version) writeFileSync(versionPath(tier), JSON.stringify({ version }));
  else rmSync(versionPath(tier), { force: true });
};

/** The state of every published model, for the administration. */
export const modelState = (t: Translate = translator()): ModelState => ({
  selected: selectedTier(),
  models: MODEL_CATALOG.map(({ tier, name, size, version }) => {
    const installed = installedModelVersion(tier);
    return { tier, name, size, installed, upToDate: installed === version, removable: !removalBlocker(tier) };
  }),
  download: modelDownload(t),
});

const installedCount = () => MODEL_CATALOG.filter(({ tier }) => installedModelVersion(tier)).length;

/** Why a model cannot be uninstalled (the translation key of the reason), undefined when it can. */
export const removalBlocker = (tier: ModelTier) => {
  if (!modelSpec(tier)) return 'errors.modelUnknown';
  if (!installedModelVersion(tier)) return 'errors.modelNotInstalled';
  // A file kept elsewhere (NUXT_MODEL_PATH, shipped with the image) is not ours to delete.
  if (!existsSync(uploadedModelPath(tier))) return 'errors.modelNotRemovable';
  if (tier === selectedTier()) return 'errors.modelActive';
  if (installedCount() <= 1) return 'errors.modelLast';
  if (download.status === 'downloading' && download.tier === tier) return 'errors.modelDownloading';
  return undefined;
};

/** Deletes an installed model and its recorded version; the chosen one and the last installed one are kept. */
export const uninstallModel = (tier: ModelTier) => {
  const blocker = removalBlocker(tier);
  if (blocker) throw new TranslatedError(blocker);
  rmSync(uploadedModelPath(tier), { force: true });
  recordModelVersion(tier, null);
  resetModel();
};

/** Starts the download in the background; the administration follows its progress. One at a time. */
export const startModelDownload = (tier: ModelTier = selectedTier()) => {
  const spec = modelSpec(tier);
  if (!spec || download.status === 'downloading') return;
  download = { status: 'downloading', tier, received: 0, total: spec.size };
  downloadModel(tier).then(
    () => (download = { status: 'idle' }),
    (error: unknown) => (download = { status: 'failed', tier, error }),
  );
};

const downloadModel = async (tier: ModelTier) => {
  const spec = modelSpec(tier)!;
  const target = uploadedModelPath(tier);
  const temporary = `${target}.download`;
  mkdirSync(dirname(target), { recursive: true });

  try {
    const response = await fetch(spec.url, { redirect: 'follow', signal: AbortSignal.timeout(30 * 60_000) });
    if (!response.ok || !response.body) throw new TranslatedError('errors.modelServer', { status: response.status });

    const hash = createHash('sha256');
    const progress = new Transform({
      transform(chunk: Buffer, _encoding, callback) {
        hash.update(chunk);
        if (download.status === 'downloading') download.received += chunk.length;
        callback(null, chunk);
      },
    });
    await pipeline(Readable.fromWeb(response.body as ReadableStream), progress, createWriteStream(temporary));

    if (hash.digest('hex') !== spec.sha256) throw new TranslatedError('errors.modelChecksum');
    await checkModel(temporary, species.length, spec.input);
  } catch (error) {
    rmSync(temporary, { force: true });
    throw error;
  }

  renameSync(temporary, target);
  recordModelVersion(tier, spec.version);
  resetModel();
};
