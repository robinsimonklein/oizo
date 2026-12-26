import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, renameSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { consola } from 'consola';
import type { SpeciesSound } from '../../shared/utils/sound';
import sounds from '../database/sounds.json';
import { cacheDir } from './dirs';
import { fileExists, saveResponse } from './media-store';
import { readSound, SAMPLE_RATE, writeSpectrogram } from './spectrogram';

const logger = consola.withTag('species-sound');
const run = promisify(execFile);

// Wikimedia asks for a User-Agent that says who is calling (https://meta.wikimedia.org/wiki/User-Agent_policy).
const USER_AGENT = 'oizo/1.0 (self-hosted bird feeder application)';

type Entry = {
  kind: SpeciesSound['kind'];
  author: string | null;
  license: string | null;
  licenseUrl: string | null;
  /** The excerpt kept, in seconds of the recording. */
  start: number;
  duration: number;
  /** On Wikimedia Commons: the file's name. */
  file?: string;
  /** On iNaturalist: the observation, and its sound's file. */
  observation?: number;
  sound?: string;
};
const SOUNDS = sounds as Record<string, Entry[]>;

const recordingUrl = ({ file, sound }: Entry) =>
  file
    ? `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(file)}`
    : `https://static.inaturalist.org/sounds/${sound}`;
const recordingPage = ({ file, observation }: Entry) =>
  file
    ? `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(file.replaceAll(' ', '_'))}`
    : `https://www.inaturalist.org/observations/${observation}`;

/** Bumped when an excerpt is made differently: each is then made again, at another address. */
const EXCERPT_VERSION = 1;
// Says which excerpt of which recording: another choice gives other files and other addresses.
const keyOf = (entry: Entry) =>
  createHash('sha256')
    .update(JSON.stringify([EXCERPT_VERSION, recordingUrl(entry), entry.start, entry.duration]))
    .digest('hex')
    .slice(0, 16);

const entriesOf = (scientificName: string | null) => (scientificName ? (SOUNDS[scientificName] ?? []) : []);

/**
 * The reference recordings of a species (song, call…), chosen once for all installations
 * (`scripts/species-sounds.mjs`), with what their license asks to show; `base` is where their files are asked for.
 * Empty for a species without any.
 */
export const speciesSounds = (scientificName: string | null, base: string): SpeciesSound[] =>
  entriesOf(scientificName).map(entry => {
    const key = keyOf(entry);
    return {
      kind: entry.kind,
      duration: entry.duration,
      audio: `${base}/${key}.m4a`,
      spectrogram: `${base}/${key}.webp`,
      maxFrequency: SAMPLE_RATE / 2,
      author: entry.author,
      license: entry.license,
      licenseUrl: entry.licenseUrl,
      source: recordingPage(entry),
    };
  });

// Four times the columns of a visit's spectrogram: it goes by enlarged, a few seconds at a time.
const HOP = 128;

const FILE = /^([\da-f]{16})\.(m4a|webp)$/;
const soundsDir = () => join(cacheDir(), 'species-sounds');

// Its loudest moment is brought just under full scale: recordings differ by tens of decibels. At most 30, or a
// near-silent one would only be noise.
const gainFor = (samples: Float32Array) => {
  let peak = 1e-4;
  for (const sample of samples) peak = Math.max(peak, Math.abs(sample));
  return Math.min(-1 - 20 * Math.log10(peak), 30);
};

/** Downloads a recording, and keeps its excerpt (AAC, which every browser plays, Safari included) and spectrogram. */
const prepare = async (entry: Entry, key: string) => {
  const response = await fetch(recordingUrl(entry), {
    headers: { 'user-agent': USER_AGENT },
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error(`${new URL(recordingUrl(entry)).host} answered ${response.status}`);
  const folder = mkdtempSync(join(tmpdir(), 'oizo-species-sound-'));
  try {
    const recording = join(folder, 'recording');
    await saveResponse(response, recording);
    const sound = await readSound(recording, SAMPLE_RATE);
    if (!sound) throw new Error('no sound in the recording');
    const excerpt = sound.samples.subarray(
      Math.round(entry.start * SAMPLE_RATE),
      Math.round((entry.start + entry.duration) * SAMPLE_RATE),
    );
    const dir = soundsDir();
    mkdirSync(dir, { recursive: true });
    // Written aside then renamed: a file that is there is whole.
    const image = join(dir, `${key}.tmp.webp`);
    const audio = join(dir, `${key}.tmp.m4a`);
    if (!(await writeSpectrogram(excerpt, image, HOP))) throw new Error('the recording is too short');
    const length = excerpt.length / SAMPLE_RATE;
    await run(
      'ffmpeg',
      [
        ...['-hide_banner', '-loglevel', 'error', '-y', '-ss', String(entry.start), '-t', String(length)],
        ...['-i', recording, '-map', '0:a:0', '-map_metadata', '-1', '-ac', '1', '-ar', '44100'],
        // A cut in the middle of a song would click.
        ...['-af', `volume=${gainFor(excerpt).toFixed(1)}dB,afade=d=0.1,afade=t=out:st=${length - 0.3}:d=0.3`],
        ...['-c:a', 'aac', '-b:a', '96k', '-movflags', '+faststart', audio],
      ],
      { timeout: 60_000 },
    );
    renameSync(image, join(dir, `${key}.webp`));
    renameSync(audio, join(dir, `${key}.m4a`));
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
};

// One download at a time per recording; a failure is not tried again for a minute.
const pending = new Map<string, Promise<void>>();
const failedAt = new Map<string, number>();
const RETRY_AFTER = 60_000;

/**
 * Where an excerpt or its spectrogram is on disk, from the name its address ends with, made the first time it is asked
 * for, then kept in the cache; null for a name that is none of the species', or when the recording cannot be had (no
 * internet access, no `ffmpeg`).
 */
export const speciesSoundFile = async (scientificName: string | null, file: string): Promise<string | null> => {
  const key = FILE.exec(file)?.[1];
  const entry = key && entriesOf(scientificName).find(item => keyOf(item) === key);
  if (!entry) return null;
  const path = join(soundsDir(), file);
  if (fileExists(path)) return path;
  if (Date.now() - (failedAt.get(key) ?? 0) < RETRY_AFTER) return null;

  let task = pending.get(key);
  if (!task) {
    task = prepare(entry, key).finally(() => pending.delete(key));
    pending.set(key, task);
  }
  try {
    await task;
    return path;
  } catch (error) {
    failedAt.set(key, Date.now());
    logger.warn(`${scientificName}: ${(error as Error).message}`);
    return null;
  }
};
