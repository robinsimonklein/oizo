import { createHash } from 'node:crypto';
import { createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream } from 'node:stream/web';
import source from '../database/model.json';
import species from '../database/species.json';
import { MODEL_IMPORTED, type ModelState } from '../../shared/utils/model';
import type { Translate } from '../../shared/utils/locale';
import { checkModel, modelPath, resetModel, uploadedModelPath } from './classifier';
import { errorMessage, TranslatedError, translator } from './i18n';

/**
 * The identification model is downloaded from the administration: it is too heavy for the Docker image built
 * from the repository. `model.json` says where to find it and its checksum; each time a new model is published, this
 * file changes and the administration offers the update.
 */
export const MODEL_SOURCE = source;

export type ModelDownload = ModelState['download'];

// The failure is kept as an error, to be written in the language of whoever asks.
type Progress =
  | { status: 'idle' }
  | { status: 'downloading'; received: number; total: number }
  | { status: 'failed'; error: unknown };

let download: Progress = { status: 'idle' };
export const modelDownload = (t: Translate = translator()): ModelDownload =>
  download.status === 'failed' ? { status: 'failed', error: errorMessage(download.error, t) } : download;

// Next to the model, its version, to know whether it is up to date.
const versionPath = () => uploadedModelPath().replace(/\.onnx$/, '.json');

/** The installed version: the downloaded one, `MODEL_IMPORTED` for a file dropped by hand, null without a model. */
export const installedModelVersion = () => {
  if (!existsSync(modelPath())) return null;
  try {
    return (JSON.parse(readFileSync(versionPath(), 'utf8')) as { version: string }).version;
  } catch {
    return MODEL_IMPORTED;
  }
};

export const recordModelVersion = (version: string | null) => {
  if (version) writeFileSync(versionPath(), JSON.stringify({ version }));
  else rmSync(versionPath(), { force: true });
};

/** Starts the download in the background; the administration follows its progress. */
export const startModelDownload = () => {
  if (download.status === 'downloading') return;
  download = { status: 'downloading', received: 0, total: source.size };
  downloadModel().then(
    () => (download = { status: 'idle' }),
    (error: unknown) => (download = { status: 'failed', error }),
  );
};

const downloadModel = async () => {
  const target = uploadedModelPath();
  const temporary = `${target}.download`;
  mkdirSync(dirname(target), { recursive: true });

  try {
    const response = await fetch(source.url, { redirect: 'follow', signal: AbortSignal.timeout(30 * 60_000) });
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

    if (hash.digest('hex') !== source.sha256) throw new TranslatedError('errors.modelChecksum');
    await checkModel(temporary, species.length);
  } catch (error) {
    rmSync(temporary, { force: true });
    throw error;
  }

  renameSync(temporary, target);
  recordModelVersion(source.version);
  resetModel();
};
