import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { consola } from 'consola';
import sharp from 'sharp';
import { z } from 'zod';
import type { Spectrogram } from '../../shared/utils/sound';
import { cacheDir } from './dirs';
import { frigateEndpoint } from './frigate';
import { clipPath, fileExists, saveResponse } from './media-store';
import { getSettings } from './settings';
import { currentPreRoll, FRIGATE_PRE_CAPTURE } from './pre-roll';
import { type ExportVisit, frigateClip } from './video-export';

const logger = consola.withTag('sound');
const run = promisify(execFile);

// Bump it when the spectrogram is computed differently (resolution, frequencies, scale): every visit's is then made
// again from its video, as long as the video is kept.
export const SPECTROGRAM_VERSION = 1;
// The sound is brought to this rate whatever the microphone's: up to 12 kHz, past the songs of garden birds.
export const SAMPLE_RATE = 24_000;
// 512 samples (21 ms) a column, a column every 512 (~47 a second): several times what a page shows of a visit, enough
// to tell a trill's notes apart, 47 Hz per row.
const WINDOW = 512;
const HOP = 512;
// Every column is kept up to what a WebP image can hold (16,383 pixels, almost 6 minutes): a page shows a visit much
// narrower, but it can be zoomed into later without computing anything again. A longer visit is drawn with fewer
// columns, each the loudest of those it gathers.
const MAX_COLUMNS = 16_383;
// Each frequency's background noise, its median level, is taken away: the feeder's hum disappears, what stands out of
// it remains. What rises less than `GATE_DB` above it is noise too (and left out, the image is then much smaller); then
// `RANGE_DB` decibels fill the scale.
const NOISE_QUANTILE = 0.5;
const GATE_DB = 9;
const RANGE_DB = 42;

/** In-place radix-2 FFT of `re` and `im`, whose length is a power of two. */
const fft = (re: Float64Array, im: Float64Array) => {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j]!, re[i]!];
      [im[i], im[j]] = [im[j]!, im[i]!];
    }
  }
  for (let size = 2; size <= n; size <<= 1) {
    const step = (-2 * Math.PI) / size;
    for (let start = 0; start < n; start += size) {
      for (let k = 0; k < size / 2; k++) {
        const cos = Math.cos(step * k);
        const sin = Math.sin(step * k);
        const a = start + k;
        const b = a + size / 2;
        const tr = re[b]! * cos - im[b]! * sin;
        const ti = re[b]! * sin + im[b]! * cos;
        re[b] = re[a]! - tr;
        im[b] = im[a]! - ti;
        re[a] = re[a]! + tr;
        im[a] = im[a]! + ti;
      }
    }
  }
};

/**
 * The spectrogram of mono samples: one byte per pixel, a row per frequency (the highest at the top, 0 Hz at the
 * bottom), a column per moment. Each frequency's background noise is taken away: 0 is its noise (or less than
 * `GATE_DB` above it), 255 is `RANGE_DB` decibels above it. A smaller `hop` gives more columns a second.
 */
export const spectrogramPixels = (samples: Float32Array, hop = HOP) => {
  const rows = WINDOW / 2;
  const frames = samples.length < WINDOW ? 0 : Math.floor((samples.length - WINDOW) / hop) + 1;
  const group = Math.max(1, Math.ceil(frames / MAX_COLUMNS));
  const columns = Math.ceil(frames / group);
  if (!columns) return null;

  const window = Float64Array.from({ length: WINDOW }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / WINDOW));
  // Decibels, column after column, each the loudest of the frames it gathers.
  const levels = new Float32Array(columns * rows).fill(-Infinity);
  const re = new Float64Array(WINDOW);
  const im = new Float64Array(WINDOW);
  for (let frame = 0; frame < frames; frame++) {
    const from = frame * hop;
    for (let i = 0; i < WINDOW; i++) {
      re[i] = samples[from + i]! * window[i]!;
      im[i] = 0;
    }
    fft(re, im);
    const column = Math.floor(frame / group);
    for (let bin = 0; bin < rows; bin++) {
      const level = 10 * Math.log10(re[bin]! ** 2 + im[bin]! ** 2 + 1e-12);
      const index = column * rows + bin;
      if (level > levels[index]!) levels[index] = level;
    }
  }

  const pixels = new Uint8Array(columns * rows);
  const line = new Float32Array(columns);
  for (let bin = 0; bin < rows; bin++) {
    for (let column = 0; column < columns; column++) line[column] = levels[column * rows + bin]!;
    const noise = line.slice().sort()[Math.floor((columns - 1) * NOISE_QUANTILE)]!;
    const row = rows - 1 - bin;
    for (let column = 0; column < columns; column++) {
      const above = line[column]! - noise;
      if (above >= GATE_DB) pixels[row * columns + column] = Math.round(Math.min(above / RANGE_DB, 1) * 255);
    }
  }
  return { pixels, columns, rows };
};

const probeSchema = z.object({
  streams: z.array(z.object({ codec_type: z.string(), start_time: z.coerce.number().optional() })).default([]),
  format: z.object({ duration: z.coerce.number() }),
});

/**
 * The sound of a video file, mono at `rate`, with where it starts in the video and the video's length, in seconds;
 * null when it has none.
 */
export const readSound = async (source: string, rate: number) => {
  const { stdout } = await run(
    'ffprobe',
    ['-v', 'error', '-show_entries', 'stream=codec_type,start_time:format=duration', '-of', 'json', source],
    { timeout: 30_000 },
  );
  const { streams, format } = probeSchema.parse(JSON.parse(stdout));
  const audio = streams.find(stream => stream.codec_type === 'audio');
  const video = streams.find(stream => stream.codec_type === 'video');
  if (!audio) return null;

  const { stdout: pcm } = await run(
    'ffmpeg',
    [
      ...['-hide_banner', '-loglevel', 'error', '-i', source],
      ...['-map', '0:a:0', '-ac', '1', '-ar', String(rate), '-f', 'f32le', 'pipe:1'],
    ],
    { encoding: 'buffer', maxBuffer: 1024 ** 3, timeout: 5 * 60_000 },
  );
  // A copy: the buffer's bytes are not always aligned on four.
  const samples = new Float32Array(new Uint8Array(pcm).buffer, 0, Math.floor(pcm.length / 4));
  // The sound may start a little after the image: the player's time is the video's.
  const offset = Math.max(0, (audio.start_time ?? 0) - (video?.start_time ?? audio.start_time ?? 0));
  return { samples, offset, duration: format.duration };
};

/** Writes the spectrogram of mono samples at `SAMPLE_RATE` as a grayscale WebP image; false when too short for one. */
export const writeSpectrogram = async (samples: Float32Array, image: string, hop?: number) => {
  const grid = spectrogramPixels(samples, hop);
  if (!grid) return false;
  await sharp(grid.pixels, { raw: { width: grid.columns, height: grid.rows, channels: 1 } })
    .webp({ lossless: true, effort: 4 })
    .toFile(image);
  return true;
};

/** The spectrogram of a video file, or null when it has no sound. */
const draw = async (source: string, image: string) => {
  const sound = await readSound(source, SAMPLE_RATE);
  if (!sound || !(await writeSpectrogram(sound.samples, image))) return null;
  return {
    duration: sound.duration,
    offset: sound.offset,
    length: sound.samples.length / SAMPLE_RATE,
    maxFrequency: SAMPLE_RATE / 2,
  } satisfies Omit<Spectrogram, 'src'>;
};

const spectrogramsDir = (visitId: number) => join(cacheDir(), 'spectrograms', String(visitId));

/** Forgets a visit's spectrograms, with its video. */
export const removeSpectrograms = (visitId: number) =>
  rmSync(spectrogramsDir(visitId), { recursive: true, force: true });

/** The path of a spectrogram image already drawn, from the key its address carries. */
export const spectrogramImage = (visitId: number, key: string) => {
  if (!/^[\da-f]{16}$/.test(key)) return null;
  const path = join(spectrogramsDir(visitId), `${key}.webp`);
  return fileExists(path) ? path : null;
};

// One at a time: the sound of a long visit takes a core for a few seconds. The same visit asked twice waits for one.
let queue: Promise<unknown> = Promise.resolve();
const pending = new Map<string, Promise<unknown>>();
const once = <T>(key: string, task: () => Promise<T>) => {
  const known = pending.get(key) as Promise<T> | undefined;
  if (known) return known;
  const result = queue.then(task, task).finally(() => pending.delete(key));
  queue = result.catch(() => {});
  pending.set(key, result);
  return result;
};

type Drawn = (Omit<Spectrogram, 'src'> & { key: string }) | null;

/**
 * A finished visit's spectrogram, drawn from its copied video, or from Frigate's cut while it is not copied; kept in
 * the cache, made again when the video or `SPECTROGRAM_VERSION` changes. Null without sound, without ffmpeg, or when
 * the video cannot be had.
 */
export const visitSpectrogram = async (visit: ExportVisit): Promise<Drawn> => {
  if (!visit.endedAt) return null;
  const copied = clipPath(visit.id);
  const copy = fileExists(copied) ? statSync(copied) : null;
  const camera = visit.detections[0]?.camera.frigateName;
  const source = copy
    ? ['copy', copy.size, copy.mtimeMs]
    : [
        'frigate',
        visit.startedAt.getTime(),
        visit.endedAt.getTime(),
        camera ? await currentPreRoll(camera) : FRIGATE_PRE_CAPTURE,
      ];
  const key = createHash('sha256')
    .update(JSON.stringify([SPECTROGRAM_VERSION, ...source]))
    .digest('hex')
    .slice(0, 16);
  const dir = spectrogramsDir(visit.id);
  const meta = join(dir, `${key}.json`);

  // What was found the first time, sound or not, is kept.
  if (fileExists(meta)) return JSON.parse(readFileSync(meta, 'utf8')) as Drawn;

  return once(`${visit.id}:${key}`, async () => {
    try {
      const drawn = await withVisitVideo(visit, async path => {
        // Older versions and videos go: one spectrogram per visit.
        rmSync(dir, { recursive: true, force: true });
        mkdirSync(dir, { recursive: true });
        return draw(path, join(dir, `${key}.webp`));
      });
      if (drawn === undefined) return null;
      const result: Drawn = drawn && { ...drawn, key };
      writeFileSync(meta, JSON.stringify(result));
      return result;
    } catch (error) {
      const missing = (error as { code?: string }).code === 'ENOENT';
      if (missing) logger.warn('ffmpeg is not installed: visits are shown without their spectrogram');
      else logger.warn(`Could not draw the spectrogram (visit ${visit.id}): ${(error as Error).message ?? error}`);
      return null;
    }
  });
};

/**
 * Runs `task` on a finished visit's video: its copy when there is one, otherwise Frigate's cut, fetched into a
 * temporary file removed afterwards. Undefined when the video cannot be had (no Frigate, no camera, Frigate refusing
 * or unreachable); `refused` is told the status of Frigate's refusal (404: it has no recording any more).
 */
export const withVisitVideo = async <T>(
  visit: ExportVisit,
  task: (_path: string) => Promise<T>,
  refused?: (_status: number) => void,
): Promise<T | undefined> => {
  const copied = clipPath(visit.id);
  if (fileExists(copied)) return task(copied);

  const { frigateUrl } = getSettings();
  const clip = await frigateClip(visit);
  if (!frigateUrl || !clip) return undefined;
  const response = await fetch(frigateEndpoint(frigateUrl, clip), { signal: AbortSignal.timeout(2 * 60_000) });
  if (!response.ok) {
    refused?.(response.status);
    return undefined;
  }
  const folder = mkdtempSync(join(tmpdir(), 'oizo-sound-'));
  try {
    const fetched = join(folder, 'clip.mp4');
    await saveResponse(response, fetched);
    return await task(fetched);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
};

/** A visit's spectrogram as its page is told of it; `base` is where its image is asked for. */
export const visitSpectrogramRef = async (visit: ExportVisit, base: string): Promise<Spectrogram | null> => {
  const drawn = await visitSpectrogram(visit);
  if (!drawn) return null;
  const { key, ...spectrogram } = drawn;
  return { ...spectrogram, src: `${base}/spectrogram.webp?v=${key}` };
};
