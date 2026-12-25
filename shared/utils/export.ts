// Exports of the observations, to keep them or to hand them to a naturalist platform. Each format is one entry of
// `EXPORT_FORMATS`; all of them start from the same observations: one per species, per day and per site, made only of
// birds whose species is settled (set by hand, or sure enough), and illustrated by the best photo among them.

import { z } from 'zod';
import type { Geoprivacy } from './inaturalist';

/** The formats an export can take. Next: a plain CSV, Darwin Core, Faune-France. */
export const EXPORT_FORMATS = ['inaturalist'] as const;
export type ExportFormat = (typeof EXPORT_FORMATS)[number];

/**
 * Which birds an export keeps: those whose species was set by hand, or also those the model is sure of (the
 * instance's "sure" threshold).
 */
export const EXPORT_RELIABILITIES = ['sure', 'reviewed'] as const;
export type ExportReliability = (typeof EXPORT_RELIABILITIES)[number];

/** The longest period an export covers, in days: a year and a day, so a whole year fits whatever the leap years. */
export const MAX_EXPORT_DAYS = 366;

const isTimeZone = (value: string) => {
  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
    return true;
  } catch {
    return false;
  }
};

const day = z.iso.date();

/** What an export is asked with: the days (local to `tz`, both included), a site or all, and which birds to keep. */
export const exportQuerySchema = z
  .object({
    from: day,
    to: day,
    // The browser's time zone: a day is the one its viewer lives, and the photos carry their local time.
    tz: z.string().max(64).refine(isTimeZone),
    site: z.preprocess(value => (value === '' ? undefined : value), z.coerce.number().int().positive().optional()),
    reliability: z.enum(EXPORT_RELIABILITIES).default('sure'),
  })
  .refine(({ from, to }) => from <= to && dayCount(from, to) <= MAX_EXPORT_DAYS);
export type ExportQuery = z.infer<typeof exportQuerySchema>;

/** Days from one `YYYY-MM-DD` to another, both included. */
export const dayCount = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / 86_400_000 + 1;

/** A date's parts in a time zone: its day (`YYYY-MM-DD`), its time (`HH:MM:SS`) and the zone's offset (`+01:00`). */
export const localParts = (date: Date, timeZone: string) => {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
      timeZoneName: 'longOffset',
    })
      .formatToParts(date)
      .map(part => [part.type, part.value]),
  );
  // `GMT+01:00`, or `GMT` alone at UTC.
  const offset = parts.timeZoneName!.replace('GMT', '') || '+00:00';
  return {
    day: `${parts.year}-${parts.month}-${parts.day}`,
    time: `${parts.hour}:${parts.minute}:${parts.second}`,
    offset,
  };
};

/** A bird whose species is settled, as an export takes it. */
export type ExportBird = {
  detectionId: string;
  siteId: number;
  speciesId: number;
  startedAt: Date;
  endedAt: Date | null;
  visitId: number;
  /** The model's confidence, or nothing when it gave none. */
  speciesScore: number | null;
  /** Its species was set by hand. */
  reviewed: boolean;
  /** How good its photo is (`photo-score.ts`), nothing when it has none (yet). */
  photoScore: number | null;
  /** It has an image to show at all. */
  hasImage: boolean;
};

/** Whether a bird's species is settled enough for an export. */
export const settledBird = (
  bird: Pick<ExportBird, 'reviewed' | 'speciesScore'>,
  reliability: ExportReliability,
  sureScore: number,
) => bird.reviewed || (reliability === 'sure' && (bird.speciesScore ?? 0) >= sureScore);

/** One observation: a species on a site, on a day. */
export type ExportObservation = {
  siteId: number;
  speciesId: number;
  /** The local day, `YYYY-MM-DD`. */
  day: string;
  /** The bird whose photo illustrates the observation: its time is the observation's. */
  cover: ExportBird;
  /** The birds of the day, one per detection. */
  birds: number;
  /** The most of them seen at once. */
  together: number;
  visits: number;
  /** At least one of them was set by hand. */
  reviewed: boolean;
  /** The model's best confidence among them. */
  bestScore: number | null;
};

/**
 * The best bird to show an observation: one with an image, the sharpest, then the one set by hand, then the one the
 * model is surest of, then the earliest.
 */
const better = (a: ExportBird, b: ExportBird) =>
  Number(b.hasImage) - Number(a.hasImage) ||
  (b.photoScore ?? -1) - (a.photoScore ?? -1) ||
  Number(b.reviewed) - Number(a.reviewed) ||
  (b.speciesScore ?? 0) - (a.speciesScore ?? 0) ||
  a.startedAt.getTime() - b.startedAt.getTime();

/** The birds that most were at once, from their times. */
const together = (birds: ExportBird[]) => {
  const changes = birds
    .flatMap(({ startedAt, endedAt }) => [
      { at: startedAt.getTime(), delta: 1 },
      { at: (endedAt ?? startedAt).getTime(), delta: -1 },
    ])
    .sort((a, b) => a.at - b.at || a.delta - b.delta);
  let present = 0;
  return changes.reduce((max, { delta }) => Math.max(max, (present += delta)), 0) || 1;
};

/**
 * The observations of settled birds, one per site, species and local day, in the order of their day then of their
 * time. Birds outside `from`–`to` (local days) are left out.
 */
export const groupObservations = (
  birds: ExportBird[],
  { from, to, tz }: Pick<ExportQuery, 'from' | 'to' | 'tz'>,
): ExportObservation[] => {
  const groups = new Map<string, { day: string; birds: ExportBird[] }>();
  for (const bird of birds) {
    const { day } = localParts(bird.startedAt, tz);
    if (day < from || day > to) continue;
    const key = `${bird.siteId}:${bird.speciesId}:${day}`;
    const group = groups.get(key) ?? { day, birds: [] };
    group.birds.push(bird);
    groups.set(key, group);
  }

  return [...groups.values()]
    .map(({ day, birds: group }) => {
      const cover = group.toSorted(better)[0]!;
      const scores = group.map(bird => bird.speciesScore).filter(score => score !== null);
      return {
        siteId: cover.siteId,
        speciesId: cover.speciesId,
        day,
        cover,
        birds: group.length,
        together: together(group),
        visits: new Set(group.map(bird => bird.visitId)).size,
        reviewed: group.some(bird => bird.reviewed),
        bestScore: scores.length ? Math.max(...scores) : null,
      };
    })
    .sort((a, b) => a.day.localeCompare(b.day) || a.cover.startedAt.getTime() - b.cover.startedAt.getTime());
};

/** A cell of a CSV file: quoted only when it has to be (iNaturalist's importer is strict about quotes). */
export const csvCell = (value: string | number | null | undefined) => {
  if (value === null || value === undefined) return '';
  const text = String(value);
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
};

export const csvLine = (cells: (string | number | null | undefined)[]) => cells.map(csvCell).join(',');

/**
 * The columns of iNaturalist's CSV import (inaturalist.org/observations/import), in their order: the importer reads them
 * by position, not by name, and wants the header line.
 */
export const INATURALIST_COLUMNS = [
  'Taxon name',
  'Date observed',
  'Description',
  'Place name',
  'Latitude',
  'Longitude',
  'Tags',
  'Geoprivacy',
] as const;

/** One row of iNaturalist's CSV import. */
export type InaturalistRow = {
  scientificName: string;
  /** Local date and time, `YYYY-MM-DD HH:MM:SS`. */
  observedAt: string;
  description: string;
  latitude: number | null;
  longitude: number | null;
  geoprivacy: Geoprivacy;
  /** The photo of the observation, in the archive: also given as a tag, to match the two up. */
  photo: string | null;
};

/** Tag of every exported observation, to find them again on iNaturalist. */
export const INATURALIST_TAG = 'Oizo';

/** iNaturalist's CSV import: a header line, then one line per observation, ends of line as RFC 4180 wants them. */
export const inaturalistCsv = (rows: InaturalistRow[]) =>
  [
    csvLine([...INATURALIST_COLUMNS]),
    ...rows.map(row =>
      csvLine([
        row.scientificName,
        row.observedAt,
        row.description,
        '',
        row.latitude === null ? null : row.latitude.toFixed(6),
        row.longitude === null ? null : row.longitude.toFixed(6),
        // Several tags are separated by commas, in one quoted cell.
        [INATURALIST_TAG, row.photo].filter(Boolean).join(', '),
        // The importer takes `obscured`, `private` or nothing (open).
        row.geoprivacy === 'open' ? '' : row.geoprivacy,
      ]),
    ),
  ].join('\r\n') + '\r\n';

/** A file name made of a scientific name: `Parus major` gives `parus-major`. */
export const fileSlug = (name: string) =>
  name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

/** What an export would hold, shown before downloading it. */
export type ExportSummary = {
  observations: number;
  /** The species, the most observed first. */
  species: { id: number; name: string; observations: number }[];
  /** Observations without a photo: their birds' images are gone. */
  withoutPhoto: number;
  /** Sites of the export without a position: their observations have none either. */
  unplacedSites: string[];
  /** Birds of the period left out because their species is not settled enough. */
  leftOut: number;
  /** Observations left out because a bird of that species, day and site was already sent to iNaturalist. */
  alreadySent: number;
  /** How positions show on iNaturalist: the setting of the iNaturalist integration, shared with sending. */
  geoprivacy: Geoprivacy;
};
