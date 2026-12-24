import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { consola } from 'consola';
import sharp from 'sharp';
import { HTTPError, type H3Event } from 'nitro/h3';
import { INTL_LOCALES, type Locale } from '../../shared/utils/locale';
import { type TimelineVisit, VIDEO_TAIL, videoLength, videoStart } from '../../shared/utils/visit';
import { cacheDir } from './dirs';
import { frigateEndpoint } from './frigate';
import { translator } from './i18n';
import { relayFrigate } from './media';
import { currentPreRoll } from './pre-roll';
import { clipPath, fileExists, saveResponse, serveFile } from './media-store';
import { getSettings } from './settings';
import {
  clockParts,
  overlayMetrics,
  overlayRows,
  presenceParts,
  renderClock,
  renderPresence,
  renderSignature,
  renderWeather,
} from './video-overlay';

const logger = consola.withTag('export');
const run = promisify(execFile);

// Bump it when the overlay is drawn differently: the videos already made are then made again.
const OVERLAY_VERSION = 2;
// A video made is kept a day: asked again (a share closed without saving), it is not encoded twice.
const KEPT = 24 * 3600_000;
const ENCODING_TIMEOUT = 10 * 60_000;

export type ExportVisit = {
  id: number;
  startedAt: Date;
  endedAt: Date | null;
  detections: { camera: { frigateName: string } }[];
};

/** How the overlay is written: its language, the clock's time zone, and the weather when the visit began, if known. */
type ExportOptions = { locale: Locale; timeZone?: string; weather?: { icon: string | null; label: string } | null };

const exportsDir = () => join(cacheDir(), 'exports');

/**
 * Frigate's cut of a finished visit's video, as the application copies it: from the camera's current pre-roll before
 * its start (or `preRoll`, the one its timeline was given) to `VIDEO_TAIL` after its end.
 */
export const frigateClip = async (visit: ExportVisit, preRoll?: number) => {
  const camera = visit.detections[0]?.camera.frigateName;
  if (!camera || !visit.endedAt) return null;
  const start = visit.startedAt.getTime() / 1000 - (preRoll ?? (await currentPreRoll(camera)));
  const end = visit.endedAt.getTime() / 1000 + VIDEO_TAIL;
  return `api/${encodeURIComponent(camera)}/start/${start}/end/${end}/clip.mp4`;
};

const attachment = (response: Response) => {
  response.headers.set('content-disposition', 'attachment');
  return response;
};

/** A visit's video as it is, to keep: the copy, or the same cut asked from Frigate while it is not copied. */
export const serveRawExport = async (event: H3Event, visit: ExportVisit) => {
  // A visit in progress has no whole video yet.
  if (!visit.endedAt) throw new HTTPError({ status: 409 });

  const path = clipPath(visit.id);
  if (fileExists(path)) {
    return attachment(serveFile(path, 'video/mp4', event.req.headers.get('range'), 'private, max-age=3600'));
  }
  const clip = await frigateClip(visit);
  if (!clip) throw new HTTPError({ status: 404 });
  return attachment(await relayFrigate(event, clip, 'video/mp4', 'no-store'));
};

const probe = async (path: string) => {
  const { stdout } = await run(
    'ffprobe',
    [
      '-v',
      'error',
      '-select_streams',
      'v:0',
      '-show_entries',
      'stream=width,height:format=duration',
      '-of',
      'json',
      path,
    ],
    { timeout: 30_000 },
  );
  const { streams, format } = JSON.parse(stdout) as {
    streams?: { width?: number; height?: number }[];
    format?: { duration?: string };
  };
  const { width, height } = streams?.[0] ?? {};
  const duration = Number(format?.duration);
  if (!width || !height || !Number.isFinite(duration) || duration <= 0) throw new Error('Unreadable video');
  return { width, height, duration };
};

/** A list of images each shown for a time, as ffmpeg's `concat` reads it; the last one is named twice to last too. */
const slideshow = (dir: string, name: string, images: Buffer[], durations: number[]) => {
  const lines = ['ffconcat version 1.0'];
  images.forEach((image, index) => {
    const file = `${name}-${index}.png`;
    writeFileSync(join(dir, file), image);
    lines.push(`file '${file}'`, `duration ${durations[index]!.toFixed(3)}`);
  });
  lines.push(`file '${name}-${images.length - 1}.png'`);
  const list = join(dir, `${name}.txt`);
  writeFileSync(list, lines.join('\n'));
  return list;
};

const purgeOldExports = (now = Date.now()) => {
  for (const file of readdirSync(exportsDir())) {
    const path = join(exportsDir(), file);
    if (now - statSync(path).mtimeMs > KEPT) rmSync(path, { force: true });
  }
};

// One video at a time: encoding takes every core it finds.
let queue: Promise<unknown> = Promise.resolve();
const inTurn = <T>(task: () => Promise<T>) => {
  const result = queue.then(task, task);
  queue = result.catch(() => {});
  return result;
};

/**
 * Burns the overlay into a visit's video: the species on screen in the top left corner, the day and time in the bottom
 * left one, the application's name in the bottom right one. The overlay is drawn as images (sharp), each shown for its
 * part of the video, and laid over it by ffmpeg, which encodes the result. Returns the file made, kept in the cache.
 */
const burnOverlay = async (source: string, key: string, timeline: TimelineVisit, options: ExportOptions) => {
  const { width, height, duration } = await probe(source);
  // Frigate starts on the key frame before the asked start: the video's extra length is all at its start.
  const expected = videoLength(timeline.recordings, videoStart(timeline), Date.parse(timeline.endedAt!));
  const lead = Math.max(0, duration - expected);

  const presence = presenceParts(overlayRows(timeline, duration, lead, translator(options.locale)), duration);
  const clock = clockParts(timeline, duration, lead);
  const intl = INTL_LOCALES[options.locale];
  const day = new Intl.DateTimeFormat(intl, { day: 'numeric', month: 'short', timeZone: options.timeZone });
  const time = new Intl.DateTimeFormat(intl, { timeStyle: 'medium', timeZone: options.timeZone });
  const labels = clock.map(({ at }) => `${day.format(at)} · ${time.format(at)}`);

  const hash = createHash('sha256')
    .update(
      JSON.stringify([
        OVERLAY_VERSION,
        key,
        statSync(source).size,
        width,
        height,
        presence,
        clock,
        labels,
        options.weather ?? null,
      ]),
    )
    .digest('hex')
    .slice(0, 16);
  mkdirSync(exportsDir(), { recursive: true });
  const target = join(exportsDir(), `${hash}.mp4`);
  if (fileExists(target)) return target;

  const metrics = overlayMetrics(width, height);
  const { margin, pill, gap } = metrics;
  const work = mkdtempSync(join(tmpdir(), 'oizo-export-'));
  try {
    const [presenceImages, clockImages, signature, weather] = await Promise.all([
      renderPresence(
        presence.map(part => part.present),
        metrics,
      ),
      renderClock(labels, metrics),
      renderSignature(metrics),
      options.weather ? renderWeather(options.weather, metrics) : null,
    ]);
    const presenceList = slideshow(
      work,
      'presence',
      presenceImages,
      presence.map(part => part.duration),
    );
    const clockList = slideshow(
      work,
      'clock',
      clockImages,
      clock.map(part => part.duration),
    );
    writeFileSync(join(work, 'signature.png'), signature);
    // The weather sits right after the clock, whose pill keeps one width.
    const clockWidth = (await sharp(clockImages[0]!).metadata()).width;
    if (weather) writeFileSync(join(work, 'weather.png'), weather);

    const bottom = height - margin - pill;
    // Next to its final place, never half-written there: the temporary folder may be on another volume.
    const partial = join(exportsDir(), `${hash}.part.mp4`);
    await run(
      'ffmpeg',
      [
        ...['-hide_banner', '-loglevel', 'error', '-y'],
        ...['-i', source],
        ...['-f', 'concat', '-safe', '0', '-i', presenceList],
        ...['-f', 'concat', '-safe', '0', '-i', clockList],
        ...['-i', join(work, 'signature.png')],
        ...(weather ? ['-i', join(work, 'weather.png')] : []),
        '-filter_complex',
        [
          `[0:v][1:v]overlay=${margin}:${margin}[a]`,
          `[a][2:v]overlay=${margin}:${bottom}[b]`,
          `[b][3:v]overlay=W-w-${margin}:${bottom}[${weather ? 'c' : 'v'}]`,
          ...(weather ? [`[c][4:v]overlay=${margin + clockWidth + gap}:${bottom}[v]`] : []),
        ].join(';'),
        ...['-map', '[v]', '-map', '0:a?'],
        // Close to the source in quality, and quick: the person is waiting for the file.
        ...['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p'],
        ...['-c:a', 'copy', '-t', duration.toFixed(3), '-movflags', '+faststart'],
        partial,
      ],
      { timeout: ENCODING_TIMEOUT },
    );
    renameSync(partial, target);
    purgeOldExports();
    return target;
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
};

/**
 * A visit's video to keep, with its overlay burnt in. Without ffmpeg on the machine, or when it fails, the video is
 * given as it is.
 */
export const serveVisitExport = async (
  event: H3Event,
  visit: ExportVisit,
  timeline: TimelineVisit,
  options: ExportOptions,
) => {
  if (!visit.endedAt) throw new HTTPError({ status: 409 });

  const copied = clipPath(visit.id);
  let fetched: string | undefined;
  try {
    const target = await inTurn(async () => {
      let source = copied;
      if (!fileExists(copied)) {
        // Not copied yet: Frigate's cut is fetched for the time of the encoding.
        const { frigateUrl } = getSettings();
        const clip = await frigateClip(visit, timeline.preRoll);
        if (!frigateUrl || !clip) throw new HTTPError({ status: 404 });
        const response = await fetch(frigateEndpoint(frigateUrl, clip), { signal: AbortSignal.timeout(5 * 60_000) });
        if (!response.ok) throw new HTTPError({ status: response.status === 404 ? 404 : 502 });
        fetched = join(mkdtempSync(join(tmpdir(), 'oizo-clip-')), 'clip.mp4');
        await saveResponse(response, fetched);
        source = fetched;
      }
      const key = [
        visit.id,
        visit.startedAt.getTime(),
        visit.endedAt!.getTime(),
        timeline.preRoll,
        options.timeZone ?? '',
      ].join(':');
      return burnOverlay(source, key, timeline, options);
    });
    return attachment(serveFile(target, 'video/mp4', event.req.headers.get('range'), 'private, no-store'));
  } catch (error) {
    if (error instanceof HTTPError) throw error;
    const missing = (error as { code?: string }).code === 'ENOENT';
    logger.warn(
      missing
        ? 'ffmpeg is not installed: the video is exported without its overlay'
        : `Could not burn the overlay (visit ${visit.id}): ${error instanceof Error ? error.message : error}`,
    );
    return serveRawExport(event, visit);
  } finally {
    if (fetched) rmSync(join(fetched, '..'), { recursive: true, force: true });
  }
};
