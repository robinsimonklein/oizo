import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import * as ort from 'onnxruntime-node';
import source from '../database/models.json';
import type { Translate } from '../../shared/utils/locale';
import type { SoundModelDownload, SoundModelState } from '../../shared/utils/sound-model';
import { modelsDir } from './dirs';
import { modelChanged } from './events';
import { errorMessage, TranslatedError, translator } from './i18n';
import { fetchCamerasWithSound } from './frigate';
import { downloadVerified } from './model-download';
import { getSettings } from './settings';

/**
 * The sound model: BirdNET+ V3.0 (K. Lisa Yang Center for Conservation Bioacoustics, Cornell, and Chemnitz University
 * of Technology; Apache 2.0), published on Zenodo as ONNX. It takes mono sound at `sampleRate`, any length (about 2 to
 * 12 seconds match its training best), and gives a score per class (`classes`), each independent of the others: several
 * birds can be heard at once. `server/database/classes/sound.json` says which species of the reference each class is.
 */
export type SoundModelSpec = {
  id: string;
  version: string;
  name: string;
  url: string;
  sha256: string;
  size: number;
  sampleRate: number;
  classes: number;
};

export const SOUND_MODEL = source.sound as SoundModelSpec;

// No usage telemetry from ONNX Runtime (see `classifier.ts`), whichever model is loaded first.
process.env.ORT_DISABLE_TELEMETRY ??= '1';

export const soundModelPath = () => join(modelsDir(), `sound-${SOUND_MODEL.id}.onnx`);
const versionPath = () => soundModelPath().replace(/\.onnx$/, '.json');

/** The installed version, null without the model. */
export const installedSoundModel = () => {
  if (!existsSync(soundModelPath())) return null;
  try {
    return (JSON.parse(readFileSync(versionPath(), 'utf8')) as { version: string }).version;
  } catch {
    return null;
  }
};

export const hasSoundModel = () => installedSoundModel() !== null;

type Progress =
  | { status: 'idle' }
  | { status: 'downloading'; received: number; total: number }
  | { status: 'failed'; error: unknown };

let download: Progress = { status: 'idle' };
const setDownload = (progress: Progress) => {
  download = progress;
  modelChanged();
};

const soundDownload = (t: Translate): SoundModelDownload =>
  download.status === 'failed' ? { status: 'failed', error: errorMessage(download.error, t) } : download;

export const soundModelState = async (t: Translate = translator()): Promise<SoundModelState> => {
  const installed = installedSoundModel();
  const { frigateUrl } = getSettings();
  const cameras = frigateUrl ? await fetchCamerasWithSound(frigateUrl).catch(() => null) : null;
  return {
    cameras,
    name: SOUND_MODEL.name,
    version: SOUND_MODEL.version,
    size: SOUND_MODEL.size,
    installed,
    upToDate: installed === SOUND_MODEL.version,
    download: soundDownload(t),
  };
};

// ONNX Runtime threads: half the machine's cores, the rest stays for the application and whatever shares the machine.
const THREADS = Math.max(1, Math.floor(availableParallelism() / 2));
const create = (path: string) =>
  ort.InferenceSession.create(path, { intraOpNumThreads: THREADS, interOpNumThreads: 1 });

/** Checks that a file is the expected model: it loads, and scores every class on a moment of silence. */
export const checkSoundModel = async (path: string, spec: SoundModelSpec = SOUND_MODEL) => {
  const candidate = await create(path);
  try {
    const samples = new Float32Array(3 * spec.sampleRate);
    const outputs = await candidate.run({
      [candidate.inputNames[0]!]: new ort.Tensor('float32', samples, [1, samples.length]),
    });
    const scores = outputs.predictions ?? outputs[candidate.outputNames[0]!];
    if (scores?.data.length !== spec.classes) {
      throw new TranslatedError('errors.modelClasses', { count: scores?.data.length ?? 0, expected: spec.classes });
    }
  } finally {
    await candidate.release();
  }
};

/** Starts the download in the background, unless one is running; the administration follows its progress. */
export const startSoundModelDownload = () => {
  if (download.status === 'downloading') return;
  setDownload({ status: 'downloading', received: 0, total: SOUND_MODEL.size });
  downloadVerified(
    SOUND_MODEL,
    soundModelPath(),
    bytes => {
      if (download.status === 'downloading') download.received += bytes;
    },
    path => checkSoundModel(path),
  )
    .then(() => writeFileSync(versionPath(), JSON.stringify({ version: SOUND_MODEL.version })))
    .then(
      () => setDownload({ status: 'idle' }),
      (error: unknown) => setDownload({ status: 'failed', error }),
    );
};

/** Deletes the model: the sound of the next visits is no longer listened to. What was heard is kept. */
export const uninstallSoundModel = () => {
  if (download.status === 'downloading') throw new TranslatedError('errors.modelDownloading');
  rmSync(soundModelPath(), { force: true });
  rmSync(versionPath(), { force: true });
  modelChanged();
};

/**
 * Runs `task` with the model loaded, then lets it go: it takes some 700 MB once loaded, and a feeder's visits leave it
 * idle most of the time. Loading it takes a fraction of a second.
 */
export const withSoundModel = async <T>(task: (_session: ort.InferenceSession) => Promise<T>) => {
  const session = await create(soundModelPath());
  try {
    return await task(session);
  } finally {
    await session.release();
  }
};

/** Scores of a batch of sound windows of the same length, `classes` per window, one after the other. */
export const scoreWindows = async (session: ort.InferenceSession, windows: Float32Array, length: number) => {
  const count = windows.length / length;
  const outputs = await session.run({
    [session.inputNames[0]!]: new ort.Tensor('float32', windows, [count, length]),
  });
  return (outputs.predictions ?? outputs[session.outputNames[0]!])!.data as Float32Array;
};
