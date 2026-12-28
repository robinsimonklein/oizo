import { and, desc, eq, gte, inArray, isNotNull, isNull, lt, ne, notExists, or } from 'drizzle-orm';
import { consola } from 'consola';
import classes from '../database/classes/sound.json';
import type { HeardSpecies } from '../../shared/utils/sound';
import type { Locale } from '../../shared/utils/locale';
import {
  cameraTable,
  detectionTable,
  speciesTable,
  visitSoundTable,
  visitSpeciesTable,
  visitTable,
} from '../database/schema';
import { useDrizzle } from './drizzle';
import { getSettings } from './settings';
import { allowedSpecies } from './site-species';
import { hasSoundModel, scoreWindows, SOUND_MODEL, withSoundModel } from './sound-model';
import { speciesName } from './species';
import { readSound, withVisitVideo } from './spectrogram';
import { TranslatedError } from './i18n';
import { reportFailure } from './jobs';
import { isDue, PATIENCE, retryAt } from './retries';

const logger = consola.withTag('sound');

/**
 * The sound of a visit is listened to in windows of 3 seconds, one every 1.5 seconds: the length BirdNET's own scripts
 * use, and the overlap its authors suggest so that a song cut by a window's edge is whole in the next one.
 */
export const WINDOW_SECONDS = 3;
export const HOP_SECONDS = 1.5;
/**
 * What is kept of each window: the species scoring at least this. The full model scores at most 0.04 on silence, so
 * this keeps every song it noticed, faint ones included, for the identification to weigh later, and leaves out noise.
 */
export const KEPT_SCORE = 0.1;
/**
 * A species is shown as heard from this score: the threshold BirdNET's authors suggest to start with (on their expert
 * annotated soundscapes, 65 % of the calls had a window scoring this or more for the right species). To be replaced by
 * one measured on each installation's reviewed birds once the sound helps the identification.
 */
export const HEARD_SCORE = 0.25;
/**
 * Bumped when what a listening keeps changes: each visit is listened to again. 2: the best window of each species the
 * image saw in the visit, however low its score, for the sound's weight in the identification to be learned.
 */
const LISTENING_VERSION = 2;
/** What `visit.sound_model` says of a visit listened to by this model and this listening. */
export const LISTENED_WITH = `${SOUND_MODEL.version}/${LISTENING_VERSION}`;

// Windows scored together: a batch takes some memory per window (3 s at 32 kHz is 384 kB of samples).
const BATCH = 16;
// A visit that just ended can still be joined by a bird, and its video still be copied: as the copy, we wait.
const SETTLE = 2 * 60_000;
// A run of the task stops starting new visits after this time; the next run goes on.
const RUN_BUDGET = 50_000;

// The species of the reference that each output of the model is, by English name (`scripts/sound/match.mjs`).
const CLASS_SPECIES = new Map(Object.entries(classes.species).map(([index, name]) => [Number(index), name]));

/** Where each window starts, in samples: the last one may go past the end, it is then completed with silence. */
export const windowStarts = (length: number, rate: number) => {
  const window = WINDOW_SECONDS * rate;
  const hop = HOP_SECONDS * rate;
  const starts: number[] = [];
  if (length <= 0) return starts;
  for (let start = 0; ; start += hop) {
    starts.push(start);
    if (start + window >= length) break;
  }
  return starts;
};

export type HeardWindow = { species: string; start: number; end: number; score: number };

/**
 * What the model heard in each window, from its scores (`classes` per window, one window after the other): the
 * species of the reference scoring at least `KEPT_SCORE`, and the `candidates` whatever their score, the times in
 * seconds of the video.
 */
export const heardWindows = (
  scores: Float32Array,
  starts: number[],
  { rate, classes: count, offset }: { rate: number; classes: number; offset: number },
  candidates: ReadonlySet<string> = new Set(),
) => {
  const heard: HeardWindow[] = [];
  starts.forEach((start, window) => {
    for (const [index, species] of CLASS_SPECIES) {
      const score = scores[window * count + index]!;
      if (score < KEPT_SCORE && !candidates.has(species)) continue;
      heard.push({
        species,
        start: offset + start / rate,
        end: offset + (start + WINDOW_SECONDS * rate) / rate,
        score,
      });
    }
  });
  return heard;
};

/**
 * What is kept of the windows: those scoring `KEPT_SCORE` or more, and for each candidate never reaching it, its best
 * window, so that what the sound said of it, however little, can be weighed.
 */
export const keptWindows = (windows: HeardWindow[]) => {
  const best = new Map<string, HeardWindow>();
  for (const window of windows) {
    const current = best.get(window.species);
    if (!current || window.score > current.score) best.set(window.species, window);
  }
  return windows.filter(
    window => window.score >= KEPT_SCORE || (best.get(window.species) === window && window.score < KEPT_SCORE),
  );
};

/** Scores every window of mono samples at the model's rate, `BATCH` at a time. */
const listen = async (samples: Float32Array, offset: number, candidates: ReadonlySet<string>) => {
  const rate = SOUND_MODEL.sampleRate;
  const length = WINDOW_SECONDS * rate;
  const starts = windowStarts(samples.length, rate);
  return withSoundModel(async session => {
    const heard: HeardWindow[] = [];
    for (let from = 0; from < starts.length; from += BATCH) {
      const batch = starts.slice(from, from + BATCH);
      const windows = new Float32Array(batch.length * length);
      batch.forEach((start, i) => windows.set(samples.subarray(start, start + length), i * length));
      const scores = await scoreWindows(session, windows, length);
      heard.push(...heardWindows(scores, batch, { rate, classes: SOUND_MODEL.classes, offset }, candidates));
    }
    return keptWindows(heard);
  });
};

type PendingVisit = {
  id: number;
  startedAt: Date;
  endedAt: Date | null;
  detections: { camera: { frigateName: string } }[];
  /** The species the image saw in the visit's birds, by English name. */
  candidates: ReadonlySet<string>;
};

/**
 * Listens to a visit's sound and keeps what was heard, replacing what an earlier listening found. A visit without
 * sound, or whose video Frigate no longer has, is marked as listened to with nothing heard. Returns false when the
 * video could not be had this time (Frigate unreachable): the visit waits for the next run.
 */
export const analyzeVisitSound = async (visit: PendingVisit) => {
  let refused = 0;
  const heard = await withVisitVideo(
    visit,
    async path => {
      const sound = await readSound(path, SOUND_MODEL.sampleRate);
      return sound ? listen(sound.samples, sound.offset, visit.candidates) : [];
    },
    status => (refused = status),
  );
  if (heard === undefined) {
    // Frigate starting again behind its proxy, or not configured: nothing against this visit.
    if ([502, 503, 504].includes(refused) || !getSettings().frigateUrl) return false;
    if (refused && refused !== 404) throw new Error(`Frigate answered ${refused}`);
  }

  const db = useDrizzle();
  const ids = new Map(
    db
      .select({ id: speciesTable.id, name: speciesTable.englishName })
      .from(speciesTable)
      .all()
      .map(row => [row.name, row.id]),
  );
  const rows = (heard ?? []).flatMap(({ species, ...window }) => {
    const speciesId = ids.get(species);
    return speciesId ? [{ visitId: visit.id, speciesId, ...window }] : [];
  });
  db.transaction(tx => {
    tx.delete(visitSoundTable).where(eq(visitSoundTable.visitId, visit.id)).run();
    if (rows.length) tx.insert(visitSoundTable).values(rows).run();
    tx.update(visitTable)
      .set({
        soundStartedAt: visit.startedAt,
        soundEndedAt: visit.endedAt,
        soundModel: LISTENED_WITH,
        soundAttempts: 0,
        soundRetryAt: null,
      })
      .where(eq(visitTable.id, visit.id))
      .run();
  });
  return true;
};

/**
 * The finished visits whose sound is still to listen to, the latest first (the ones looked at now), then the older
 * ones down to the first: those of before the model was installed are listened to as well. When the videos are copied,
 * a visit waits for its copy, so as not to ask Frigate twice, unless the copy gave up. A visit also waits for its birds
 * to be identified: their candidates are what the listening keeps, however faint.
 */
const pendingVisits = (now: number): (PendingVisit & { soundAttempts: number })[] => {
  const { saveClips } = getSettings();
  const db = useDrizzle();
  const visits = db
    .select({
      id: visitTable.id,
      startedAt: visitTable.startedAt,
      endedAt: visitTable.endedAt,
      soundAttempts: visitTable.soundAttempts,
    })
    .from(visitTable)
    .where(
      and(
        isDue(visitTable.soundAttempts, visitTable.soundRetryAt, now),
        isNotNull(visitTable.endedAt),
        lt(visitTable.endedAt, new Date(now - SETTLE)),
        or(
          isNull(visitTable.soundModel),
          ne(visitTable.soundModel, LISTENED_WITH),
          ne(visitTable.soundStartedAt, visitTable.startedAt),
          ne(visitTable.soundEndedAt, visitTable.endedAt),
        ),
        notExists(
          db
            .select({ id: detectionTable.id })
            .from(detectionTable)
            .where(
              and(
                eq(detectionTable.visitId, visitTable.id),
                isNull(detectionTable.identifiedAt),
                isNull(detectionTable.dismissedAt),
                eq(detectionTable.hasSnapshot, true),
                lt(detectionTable.identificationAttempts, PATIENCE),
              ),
            ),
        ),
        saveClips
          ? or(
              and(eq(visitTable.clipStartedAt, visitTable.startedAt), eq(visitTable.clipEndedAt, visitTable.endedAt)),
              gte(visitTable.clipAttempts, PATIENCE),
            )
          : undefined,
      ),
    )
    .orderBy(desc(visitTable.startedAt))
    .limit(20)
    .all();
  return visits.map(visit => {
    const camera = db
      .select({ frigateName: cameraTable.frigateName })
      .from(detectionTable)
      .innerJoin(cameraTable, eq(cameraTable.id, detectionTable.cameraId))
      .where(eq(detectionTable.visitId, visit.id))
      .limit(1)
      .get();
    return { ...visit, detections: camera ? [{ camera }] : [], candidates: visitCandidates(visit.id) };
  });
};

/** The species the image saw in a visit's birds (each bird's candidates), by English name. */
const visitCandidates = (visitId: number) => {
  const db = useDrizzle();
  const ids = new Set(
    db
      .select({ alternatives: detectionTable.alternatives })
      .from(detectionTable)
      .where(and(eq(detectionTable.visitId, visitId), isNull(detectionTable.dismissedAt)))
      .all()
      .flatMap(({ alternatives }) => (alternatives ?? []).map(({ speciesId }) => speciesId)),
  );
  if (!ids.size) return new Set<string>();
  return new Set(
    db
      .select({ name: speciesTable.englishName })
      .from(speciesTable)
      .where(inArray(speciesTable.id, [...ids]))
      .all()
      .map(({ name }) => name),
  );
};

/** The `sound` task: listens to the visits waiting for it, for `RUN_BUDGET` at most. Returns how many it did. */
export const analyzePendingSounds = async (now = Date.now()) => {
  if (!hasSoundModel()) return 0;
  const start = Date.now();
  let done = 0;
  for (const visit of pendingVisits(now)) {
    if (Date.now() - start > RUN_BUDGET) break;
    try {
      if (!(await analyzeVisitSound(visit))) {
        reportFailure(new TranslatedError('jobs.reason.noAnswer', { name: 'Frigate' }));
        break;
      }
      done++;
    } catch (error) {
      // Not this visit's fault, the next ones would fail as well: they all wait, without counting a try.
      if ((error as { code?: string }).code === 'ENOENT') {
        reportFailure(new TranslatedError('jobs.reason.ffmpeg'));
        logger.warn('ffmpeg is not installed: the sound of visits is not listened to');
        break;
      }
      if ((error as Error).message === 'fetch failed') {
        reportFailure(new TranslatedError('jobs.reason.noAnswer', { name: 'Frigate' }));
        break;
      }
      // One video that cannot be read does not hold back the others.
      reportFailure(error);
      logger.warn(`Could not listen to the visit's sound (visit ${visit.id}): ${(error as Error).message ?? error}`);
      const attempts = visit.soundAttempts + 1;
      useDrizzle()
        .update(visitTable)
        .set({ soundAttempts: attempts, soundRetryAt: retryAt(attempts, now) })
        .where(eq(visitTable.id, visit.id))
        .run();
    }
  }
  return done;
};

/**
 * The species heard during a visit, best first, among those the site's identification may suggest: the sound only
 * says something of the species the image can name. A species is heard from `HEARD_SCORE`; its moments are the
 * windows where it reached it, merged when they overlap.
 */
export const heardSpecies = (visit: { id: number; siteId: number }, locale: Locale): HeardSpecies[] => {
  const rows = useDrizzle()
    .select({
      start: visitSoundTable.start,
      end: visitSoundTable.end,
      score: visitSoundTable.score,
      species: speciesTable,
    })
    .from(visitSoundTable)
    .innerJoin(speciesTable, eq(speciesTable.id, visitSoundTable.speciesId))
    .where(and(eq(visitSoundTable.visitId, visit.id), gte(visitSoundTable.score, HEARD_SCORE)))
    .orderBy(visitSoundTable.start)
    .all();
  const allowed = allowedSpecies(visit.siteId);
  const seen = new Set(
    useDrizzle()
      .select({ speciesId: visitSpeciesTable.speciesId })
      .from(visitSpeciesTable)
      .where(eq(visitSpeciesTable.visitId, visit.id))
      .all()
      .map(row => row.speciesId),
  );

  const bySpecies = new Map<number, HeardSpecies>();
  for (const { start, end, score, species } of rows) {
    if (allowed && !allowed.has(species.englishName)) continue;
    let entry = bySpecies.get(species.id);
    if (!entry) {
      entry = {
        speciesId: species.id,
        name: speciesName(species, locale),
        scientificName: species.scientificName ?? '',
        seen: seen.has(species.id),
        score: 0,
        moments: [],
      };
      bySpecies.set(species.id, entry);
    }
    entry.score = Math.max(entry.score, score);
    const last = entry.moments.at(-1);
    if (last && start <= last.end) last.end = Math.max(last.end, end);
    else entry.moments.push({ start, end });
  }
  return [...bySpecies.values()].sort((a, b) => b.score - a.score);
};
