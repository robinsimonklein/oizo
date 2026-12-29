import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { useStorage } from 'nitro/storage';
import sharp from 'sharp';
import type { Locale, Translate } from '../../shared/utils/locale';
import { formatTemperature } from '../../shared/utils/format';
import { skyOf, type Weather } from '../../shared/utils/weather';
import { cacheDir } from './dirs';
import { SKY_ICON_BODIES } from './sky-icons';
import { birdPosition, type TimelineVisit, videoInstant, videoStart } from '../../shared/utils/visit';

// The colors of the species in the interface (`--species-*` in `main.css`), which a video cannot read.
const SPECIES_HEX = ['#7fb294', '#f2a886', '#8fb4d9', '#edcb6e', '#b9a3d6', '#e39aae'];
const OTHER_HEX = '#c3ccc0';

/** One per species, as in the player: when its birds are on screen, in seconds of the video. */
export type OverlayRow = { label: string; color: string; spans: { start: number; end: number }[] };
export type OverlayPresence = { label: string; color: string; count: number };

/**
 * A visit's species along its video, as the player draws them (`useVisitTracks`): `total` is the video's real length,
 * `lead` what Frigate added before the asked start.
 */
export const overlayRows = (visit: TimelineVisit, total: number, lead: number, t: Translate): OverlayRow[] => {
  const from = videoStart(visit);
  const position = (detection: TimelineVisit['detections'][number], at: string) =>
    birdPosition(visit.recordings, from, detection, at) + lead;
  const clamp = (seconds: number, min: number) => Math.min(Math.max(seconds, min), total);

  const row = (label: string, color: string, own: TimelineVisit['detections']) => ({
    label,
    color,
    spans: own.map(detection => {
      const start = clamp(position(detection, detection.startedAt), 0);
      // Frigate ends a detection seconds after it last saw the bird.
      const left = detection.lastSeenAt ?? detection.endedAt;
      return { start, end: left ? clamp(position(detection, left), start) : total };
    }),
  });

  const named = visit.species.filter(group => group.id !== null);
  const rows = visit.species.map(group =>
    row(
      group.name ?? t('visit.unknownSpecies'),
      group.id === null ? OTHER_HEX : (SPECIES_HEX[named.indexOf(group)] ?? OTHER_HEX),
      visit.detections.filter(
        detection => detection.speciesId === group.id && (group.id !== null || !detection.identifying),
      ),
    ),
  );
  const waiting = visit.detections.filter(detection => detection.speciesId === null && detection.identifying);
  if (waiting.length) rows.push(row(t('visit.identifying'), OTHER_HEX, waiting));
  return rows.filter(({ spans }) => spans.length);
};

/** The species on screen at a second of the video, with how many of their birds. */
export const overlayPresent = (rows: OverlayRow[], seconds: number): OverlayPresence[] =>
  rows.flatMap(({ label, color, spans }) => {
    const count = spans.filter(span => seconds >= span.start && seconds < span.end).length;
    return count ? [{ label, color, count }] : [];
  });

/** The video cut where the species on screen change: each part with who is there and how long it lasts. */
export const presenceParts = (rows: OverlayRow[], total: number) => {
  const cuts = [...new Set([0, total, ...rows.flatMap(({ spans }) => spans.flatMap(span => [span.start, span.end]))])]
    .filter(cut => cut >= 0 && cut <= total)
    .sort((a, b) => a - b);

  const parts: { duration: number; present: OverlayPresence[] }[] = [];
  let before = '';
  cuts.slice(0, -1).forEach((cut, index) => {
    const duration = cuts[index + 1]! - cut;
    const present = overlayPresent(rows, cut + duration / 2);
    const key = JSON.stringify(present);
    if (parts.length && key === before) parts.at(-1)!.duration += duration;
    else parts.push({ duration, present });
    before = key;
  });
  return parts;
};

// Fine enough for a clock that shows seconds; what was not recorded makes it jump.
const CLOCK_STEP = 0.05;

/** The video cut where its clock changes second: each part with its instant and how long it lasts. */
export const clockParts = (
  visit: Pick<TimelineVisit, 'startedAt' | 'recordings' | 'preRoll'>,
  total: number,
  lead: number,
) => {
  const from = videoStart(visit);
  const parts: { duration: number; at: number }[] = [];
  for (let index = 0; index * CLOCK_STEP < total; index++) {
    const start = index * CLOCK_STEP;
    const duration = Math.min(CLOCK_STEP, total - start);
    const instant = videoInstant(visit.recordings, from, start + duration / 2 - lead);
    const at = Math.floor(instant / 1000) * 1000;
    if (parts.at(-1)?.at === at) parts.at(-1)!.duration += duration;
    else parts.push({ duration, at });
  }
  return parts;
};

// By night, the skies drawn with a sun are drawn with a moon.
const NIGHT_ICONS: Record<string, string> = { sun: 'moon', 'cloud-sun': 'cloud-moon' };

/**
 * The weather when the visit began, as its pill says it: the sky as the interface's small icon, and the temperature;
 * without a temperature, the sky in words. Null when neither is known.
 */
export const overlayWeather = (
  weather: Pick<Weather, 'temperature' | 'weatherCode'> | null,
  night: boolean,
  locale: Locale,
  t: Translate,
): { icon: string | null; label: string } | null => {
  if (!weather) return null;
  const sky = skyOf(weather.weatherCode);
  const day = sky?.icon.replace(/^i-ph-/, '');
  const icon = day ? (night && NIGHT_ICONS[day]) || day : null;
  if (weather.temperature !== null) return { icon, label: formatTemperature(locale, weather.temperature) };
  return sky ? { icon, label: t(`weather.sky.${sky.kind}`) } : null;
};

/** Sizes of the overlay for a video: they follow its height, discreet yet readable on a phone held upright. */
export const overlayMetrics = (width: number, height: number) => {
  const size = Math.max(Math.round(height * 0.026), 10);
  return {
    width,
    height,
    size,
    margin: size,
    padding: Math.round(size * 0.7),
    pill: Math.round(size * 1.8),
    gap: Math.round(size * 0.45),
    dot: Math.round(size * 0.6),
  };
};
type Metrics = ReturnType<typeof overlayMetrics>;

// The interface's font, bundled with the server (`server/assets/fonts/`, under the SIL Open Font License next to it).
// Pango needs it as a file: it is written once in the cache folder. On macOS sharp only draws with the system's fonts:
// there, and without the file, the system's sans-serif is used unless Geist is installed.
const FONT = 'Geist, sans-serif';
let fontFile: Promise<string | undefined> | undefined;
const geist = () =>
  (fontFile ??= (async () => {
    const data = await useStorage('assets:server').getItemRaw<Uint8Array>('fonts/Geist-Medium.ttf');
    if (!data) return undefined;
    const path = join(cacheDir(), 'fonts', 'Geist-Medium.ttf');
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, Buffer.from(data));
    return path;
  })().catch(() => undefined));

const escape = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

/** A line of text as an image. `markup` is Pango's: colors and figures of one width (`tnum`). */
const textImage = async (markup: string, size: number) => {
  const { data, info } = await sharp({
    text: {
      text: `<span font_desc="${FONT} Medium ${size}px" font_features="tnum">${markup}</span>`,
      fontfile: await geist(),
      rgba: true,
      dpi: 72,
    },
  })
    .png()
    .toBuffer({ resolveWithObject: true });
  return { input: data, width: info.width, height: info.height };
};

const white = (text: string, alpha = 100) => `<span foreground="#ffffff" alpha="${alpha}%">${escape(text)}</span>`;

const canvas = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } });

const shape = (width: number, height: number, body: string) =>
  Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${body}</svg>`);

/**
 * The species on screen, a pill each with its color, as the player names them: one image per part of the video, all of
 * the same size. A pill that would go past the frame starts a new line.
 */
export const renderPresence = async (states: OverlayPresence[][], metrics: Metrics) => {
  const { size, padding, pill, gap, dot } = metrics;
  const width = metrics.width - metrics.margin * 2;

  const laid = await Promise.all(
    states.map(async present => {
      let left = 0;
      let top = 0;
      const pills = [];
      for (const { label, color, count } of present) {
        const text = await textImage(white(label) + (count > 1 ? white(` ×${count}`, 70) : ''), size);
        const box = Math.min(padding + dot + gap + text.width + padding, width);
        if (left > 0 && left + box > width) {
          left = 0;
          top += pill + gap;
        }
        pills.push({ left, top, box, color, text });
        left += box + gap;
      }
      return { pills, height: top + pill };
    }),
  );
  const height = Math.max(...laid.map(state => state.height), pill);

  return Promise.all(
    laid.map(({ pills }) =>
      canvas(width, height)
        .composite(
          pills.flatMap(({ left, top, box, color, text }) => [
            {
              input: shape(
                box,
                pill,
                `<rect width="${box}" height="${pill}" rx="${pill / 2}" fill="#000" fill-opacity="0.6"/>` +
                  `<circle cx="${padding + dot / 2}" cy="${pill / 2}" r="${dot / 2}" fill="${color}"/>`,
              ),
              left,
              top,
            },
            {
              input: text.input,
              left: left + padding + dot + gap,
              top: top + Math.round((pill - text.height) / 2),
            },
          ]),
        )
        .png()
        .toBuffer(),
    ),
  );
};

/** The day and time of each part of the video, in a pill: all of the same size, so that it does not move. */
export const renderClock = async (labels: string[], metrics: Metrics) => {
  const { size, padding, pill } = metrics;
  const texts = await Promise.all(labels.map(label => textImage(white(label), size)));
  const width = Math.max(...texts.map(text => text.width)) + padding * 2;
  const backdrop = shape(
    width,
    pill,
    `<rect width="${width}" height="${pill}" rx="${pill / 2}" fill="#000" fill-opacity="0.6"/>`,
  );

  return Promise.all(
    texts.map(text =>
      canvas(width, pill)
        .composite([
          { input: backdrop, left: 0, top: 0 },
          { input: text.input, left: padding, top: Math.round((pill - text.height) / 2) },
        ])
        .png()
        .toBuffer(),
    ),
  );
};

/** The weather when the visit began, in a pill of its own next to the clock: the sky's icon, then the temperature. */
export const renderWeather = async ({ icon, label }: { icon: string | null; label: string }, metrics: Metrics) => {
  const { size, padding, pill, gap } = metrics;
  const text = await textImage(white(label), size);
  const body = icon ? SKY_ICON_BODIES[icon] : undefined;
  // A little larger than the text, as an icon sits next to it in the interface.
  const drawn = body ? Math.round(size * 1.25) : 0;
  const width = padding + (drawn ? drawn + gap : 0) + text.width + padding;

  return canvas(width, pill)
    .composite([
      {
        input: shape(
          width,
          pill,
          `<rect width="${width}" height="${pill}" rx="${pill / 2}" fill="#000" fill-opacity="0.6"/>`,
        ),
        left: 0,
        top: 0,
      },
      ...(body
        ? [
            {
              input: Buffer.from(
                `<svg xmlns="http://www.w3.org/2000/svg" width="${drawn}" height="${drawn}" viewBox="0 0 256 256" color="#fff">${body}</svg>`,
              ),
              left: padding,
              top: Math.round((pill - drawn) / 2),
            },
          ]
        : []),
      { input: text.input, left: width - padding - text.width, top: Math.round((pill - text.height) / 2) },
    ])
    .png()
    .toBuffer();
};

/** The application's name, as a watermark: no backdrop, partly transparent, on the line of the clock across from it. */
export const renderSignature = async (metrics: Metrics) => {
  const { size, pill } = metrics;
  // A little larger than the rest, to stay legible without its backdrop.
  const text = await textImage(white('oizo', 65), Math.round(size * 1.2));
  return canvas(text.width, pill)
    .composite([{ input: text.input, left: 0, top: Math.round((pill - text.height) / 2) }])
    .png()
    .toBuffer();
};
