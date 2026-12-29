import { and, desc, eq, gte, inArray, isNotNull, isNull, lt, lte, ne, or } from 'drizzle-orm';
import {
  BACK_AFTER_DAYS,
  RARE_OCCURRENCES,
  REVIEW_REMINDER_THRESHOLD,
  RETURN_AFTER_DAYS,
  seasonOf,
  seasonStart,
  type NotificationType,
} from '../../shared/utils/notification';
import type { Locale } from '../../shared/utils/locale';
import {
  detectionTable,
  siteSpeciesTable,
  siteTable,
  speciesTable,
  visitSpeciesTable,
  visitTable,
} from '../database/schema';
import { useDrizzle } from './drizzle';
import { hasModel } from './classifier';
import { translator } from './i18n';
import { waitingForIdentification } from './identification';
import { visitRarity } from './seasonal-rarity';
import { getSettings } from './settings';
import { speciesName } from './species';
import { visitGapOf } from './visit-gap';
import { DAY } from '../../shared/utils/time';

/** A rare species coming back after less than this time does not deserve a new message. */
const RARE_REPEAT_DAYS = 7;
/** Older visits no longer trigger anything: the application may have been stopped. */
const LOOKBACK = 3 * 3600 * 1000;

/** Margin after a visit's gap before it counts as over. */
const SETTLED_MARGIN = 30 * 1000;

/** The visits of a site that ended before this are over: no bird has been seen for the site's visit gap. */
const settledBefore = (site: typeof siteTable.$inferSelect, now: Date) =>
  new Date(now.getTime() - visitGapOf(site) - SETTLED_MARGIN);

/** What a notification says, in the language of each recipient. */
export type NotificationText = { title: string; body: string };

export type NotificationDraft = {
  type: NotificationType;
  key: string;
  url: string;
  /** A photo of the event, relative to the application: shown where the device can (not on iOS). */
  image?: string;
  /** When the visit announced started. */
  startedAt?: Date;
  /** The text in the recipient's language, with times in their time zone (the server's if unknown). */
  render: (_locale: Locale, _timeZone?: string) => NotificationText;
};

/**
 * The time of day of `date` for a recipient. iOS only shows when a notification arrived, which can be much later
 * (quiet hours), so the texts give when the event happened.
 */
export const clock = (date: Date, locale: Locale, timeZone?: string) => {
  const options: Intl.DateTimeFormatOptions = { hour: 'numeric', minute: '2-digit' };
  try {
    return new Intl.DateTimeFormat(locale, { ...options, timeZone }).format(date);
  } catch {
    return new Intl.DateTimeFormat(locale, options).format(date);
  }
};

/** True when the installation has a single site: naming it in every notification would only take room. */
export const isSingleSite = () => useDrizzle().select({ id: siteTable.id }).from(siteTable).limit(2).all().length === 1;

/** The text that leaves out the site's name (`…Single`) when there is only one. */
export const siteVariant = (key: string, single: boolean) => (single ? `${key}Single` : key);

/** An absence in days, or in months beyond two. */
const absenceText = (t: ReturnType<typeof translator>, milliseconds: number) => {
  const days = Math.floor(milliseconds / DAY);
  return days < 60
    ? t('notifications.durations.days', { count: days })
    : t('notifications.durations.months', { count: Math.round(days / 30.44) });
};

/** The crop of the visit's best detection of a species, for the notification's photo. */
export const photoOf = (visitId: number, speciesId: number) => {
  const detection = useDrizzle()
    .select({ id: detectionTable.id })
    .from(detectionTable)
    .where(
      and(
        eq(detectionTable.visitId, visitId),
        eq(detectionTable.speciesId, speciesId),
        eq(detectionTable.hasSnapshot, true),
        isNull(detectionTable.dismissedAt),
      ),
    )
    .orderBy(desc(detectionTable.speciesScore))
    .limit(1)
    .get();
  return detection ? `/api/detections/${encodeURIComponent(detection.id)}/crop.jpg?w=640` : undefined;
};

/** The same, of the visit's most certain bird, whatever its species. */
const bestPhotoOf = (visitId: number) => {
  const best = useDrizzle()
    .select({ id: visitSpeciesTable.speciesId })
    .from(visitSpeciesTable)
    .where(eq(visitSpeciesTable.visitId, visitId))
    .orderBy(desc(visitSpeciesTable.score))
    .limit(1)
    .get();
  return best && photoOf(visitId, best.id);
};

/** A species kept to judge novelty: the model is sure of it, or someone set it by hand. */
const trusted = (sureScore: number) =>
  or(eq(visitSpeciesTable.reviewed, true), gte(visitSpeciesTable.score, sureScore));

/**
 * Rare: rare in the sector at this time of year (out of its season included), or, without GBIF's months, absent from
 * the local list or rarely observed; never a species chosen by hand.
 */
const isRareAt = (siteId: number, speciesId: number, date: Date) => {
  const db = useDrizzle();
  const listed = db
    .select()
    .from(siteSpeciesTable)
    .where(and(eq(siteSpeciesTable.siteId, siteId), eq(siteSpeciesTable.speciesId, speciesId)))
    .get();
  if (listed?.choice === 'include') return false;
  const seasonal = visitRarity(siteId, date, [speciesId]).get(speciesId);
  if (seasonal) return seasonal.level === 'rare';
  const hasList = db.select().from(siteSpeciesTable).where(eq(siteSpeciesTable.siteId, siteId)).limit(1).get();
  return !!hasList && (listed?.occurrences ?? 0) < RARE_OCCURRENCES;
};

/** How long a visit that is over waits for its birds to be identified: all named, they make one notification. */
const IDENTIFICATION_WAIT = 5 * 60 * 1000;

/** True while a bird of the visit waits for its species. */
const isBeingIdentified = (visitId: number) =>
  !!useDrizzle()
    .select({ id: detectionTable.id })
    .from(detectionTable)
    .where(and(eq(detectionTable.visitId, visitId), waitingForIdentification))
    .limit(1)
    .get();

/** True when a visit can be announced: it is over, and its birds have their species or waited long enough for it. */
const isReady = (visit: typeof visitTable.$inferSelect, site: typeof siteTable.$inferSelect, now: Date) => {
  const since = settledBefore(site, now).getTime() - visit.endedAt!.getTime();
  return since >= 0 && (since >= IDENTIFICATION_WAIT || !hasModel() || !isBeingIdentified(visit.id));
};

/**
 * The notifications that recent, settled visits deserve: no more detections will change them. Each
 * event has a stable key, which avoids notifying it twice even if the visit is recomputed.
 */
export const visitDrafts = (now: Date): NotificationDraft[] => {
  const db = useDrizzle();
  const { sureSpeciesScore } = getSettings();

  const candidates = db
    .select({ visit: visitTable, species: speciesTable, site: siteTable })
    .from(visitSpeciesTable)
    .innerJoin(visitTable, eq(visitSpeciesTable.visitId, visitTable.id))
    .innerJoin(speciesTable, eq(visitSpeciesTable.speciesId, speciesTable.id))
    .innerJoin(siteTable, eq(visitTable.siteId, siteTable.id))
    .where(
      and(
        isNotNull(visitTable.endedAt),
        lte(visitTable.endedAt, now),
        gte(visitTable.endedAt, new Date(now.getTime() - LOOKBACK)),
        trusted(sureSpeciesScore),
      ),
    )
    .all()
    .filter(({ visit, site }) => isReady(visit, site, now));

  const drafts: NotificationDraft[] = [];
  const claimed = new Set<string>();
  const single = isSingleSite();

  for (const { visit, species, site } of candidates) {
    // The last earlier visit of the same species on this site.
    const previous = db
      .select({ endedAt: visitTable.endedAt, startedAt: visitTable.startedAt })
      .from(visitSpeciesTable)
      .innerJoin(visitTable, eq(visitSpeciesTable.visitId, visitTable.id))
      .where(
        and(
          eq(visitTable.siteId, site.id),
          eq(visitSpeciesTable.speciesId, species.id),
          lt(visitTable.startedAt, visit.startedAt),
          ne(visitTable.id, visit.id),
          trusted(sureSpeciesScore),
        ),
      )
      .all()
      .reduce<number | null>((latest, row) => Math.max(latest ?? 0, (row.endedAt ?? row.startedAt).getTime()), null);

    const isRare = isRareAt(site.id, species.id, visit.startedAt);

    const url = `/visits/${visit.id}`;
    const where = site.name;
    // The species' name alone as title: iOS cuts it after one line. The body says what happened.
    const title = (locale: Locale) => speciesName(species, locale);
    let draft: Omit<NotificationDraft, 'image'> | undefined;

    if (previous === null) {
      draft = {
        type: 'new_species',
        key: `new_species:${site.id}:${species.id}`,
        url,
        startedAt: visit.startedAt,
        render: (locale, timeZone) => {
          const t = translator(locale);
          return {
            title: title(locale),
            body: t(siteVariant(`notifications.messages.newSpecies.${isRare ? 'bodyRare' : 'body'}`, single), {
              site: where,
              time: clock(visit.startedAt, locale, timeZone),
            }),
          };
        },
      };
    } else if (isRare && visit.startedAt.getTime() - previous >= RARE_REPEAT_DAYS * DAY) {
      draft = {
        type: 'rare',
        key: `rare:${site.id}:${species.id}:${visit.startedAt.toISOString().slice(0, 10)}`,
        url,
        render: (locale, timeZone) => {
          const t = translator(locale);
          return {
            title: title(locale),
            body: t(siteVariant('notifications.messages.rare.body', single), {
              site: where,
              time: clock(visit.startedAt, locale, timeZone),
            }),
          };
        },
      };
    } else {
      const start = seasonStart(visit.startedAt);
      const absence = visit.startedAt.getTime() - previous;
      if (previous < start.getTime() && absence >= RETURN_AFTER_DAYS * DAY) {
        const season = seasonOf(visit.startedAt, site.latitude);
        draft = {
          type: 'season_first',
          key: `season_first:${site.id}:${species.id}:${start.toISOString().slice(0, 10)}`,
          url,
          render: locale => {
            const t = translator(locale);
            const away = absenceText(t, absence);
            return {
              title: title(locale),
              body: season
                ? t(siteVariant('notifications.messages.seasonFirst.body', single), {
                    season: t(`notifications.seasons.${season}`),
                    site: where,
                    absence: away,
                  })
                : t(siteVariant('notifications.messages.seasonFirst.bodyNoSeason', single), {
                    site: where,
                    absence: away,
                  }),
            };
          },
        };
      } else if (absence >= BACK_AFTER_DAYS * DAY) {
        // Back after an absence, whatever the season.
        draft = {
          type: 'back',
          key: `back:${site.id}:${species.id}:${visit.startedAt.toISOString().slice(0, 10)}`,
          url,
          render: (locale, timeZone) => {
            const t = translator(locale);
            return {
              title: title(locale),
              body: t(siteVariant('notifications.messages.back.body', single), {
                site: where,
                absence: absenceText(t, absence),
                time: clock(visit.startedAt, locale, timeZone),
              }),
            };
          },
        };
      }
    }

    // Two visits of the same species in the same batch give only one notification.
    if (draft && !claimed.has(draft.key)) {
      claimed.add(draft.key);
      drafts.push({ ...draft, image: photoOf(visit.id, species.id) });
    }
  }
  return drafts;
};

/** Older visits are not announced one by one, unlike a rare event: the news would be stale. */
const VISIT_LOOKBACK = 30 * 60 * 1000;
/** Species named in a message about several visits; the others are counted. */
const VISIT_NAMED = 4;

const visitKey = (id: number) => `visit:${id}`;

/** The names of a visit's species the model is sure of, or set by hand. */
const namesOf = (visitIds: number[]) => {
  const rows = useDrizzle()
    .select({ species: speciesTable, visitId: visitSpeciesTable.visitId })
    .from(visitSpeciesTable)
    .innerJoin(speciesTable, eq(visitSpeciesTable.speciesId, speciesTable.id))
    .where(and(inArray(visitSpeciesTable.visitId, visitIds), trusted(getSettings().sureSpeciesScore)))
    .all();
  // The species of the most visits first.
  const bySpecies = [...Map.groupBy(rows, row => row.species.id).values()].sort((a, b) => b.length - a.length);
  return (locale: Locale) => {
    const t = translator(locale);
    const names = bySpecies.slice(0, VISIT_NAMED).map(([row]) => speciesName(row!.species, locale));
    const others = bySpecies.length - names.length;
    if (others) names.push(t('notifications.messages.visit.others', { count: others }));
    if (!names.length) return t('notifications.messages.visit.unknown');
    return new Intl.ListFormat(locale, { type: 'conjunction' }).format(names);
  };
};

/**
 * Every recent, settled visit, for the accounts that want them all. One merged or split by hand is left out: it was
 * announced before, and someone has it on screen.
 */
export const everyVisitDrafts = (now: Date): NotificationDraft[] => {
  const db = useDrizzle();
  const visits = db
    .select({ visit: visitTable, site: siteTable })
    .from(visitTable)
    .innerJoin(siteTable, eq(visitTable.siteId, siteTable.id))
    .where(
      and(
        isNull(visitTable.lockedAt),
        lte(visitTable.endedAt, now),
        gte(visitTable.endedAt, new Date(now.getTime() - LOOKBACK)),
      ),
    )
    .orderBy(visitTable.startedAt)
    .all()
    .filter(({ visit, site }) => {
      const since = settledBefore(site, now).getTime() - visit.endedAt!.getTime();
      return since <= VISIT_LOOKBACK && isReady(visit, site, now);
    });
  const single = isSingleSite();

  return visits.map(({ visit, site }) => ({
    type: 'visit',
    key: visitKey(visit.id),
    url: `/visits/${visit.id}`,
    image: bestPhotoOf(visit.id),
    render: (locale, timeZone) => ({
      title: namesOf([visit.id])(locale),
      body: translator(locale)(siteVariant('notifications.messages.visit.body', single), {
        site: site.name,
        time: clock(visit.startedAt, locale, timeZone),
      }),
    }),
  }));
};

/**
 * One text for several visits that wait together, from the keys of their notifications. Null when none is left: they
 * were merged or removed meanwhile.
 */
export const groupedVisitsText = (keys: string[], locale: Locale, timeZone?: string): NotificationText | null => {
  const ids = keys.map(key => Number(key.split(':')[1]));
  const visits = useDrizzle()
    .select({ id: visitTable.id, startedAt: visitTable.startedAt })
    .from(visitTable)
    .where(inArray(visitTable.id, ids))
    .orderBy(visitTable.startedAt)
    .all();
  if (!visits.length) return null;
  const t = translator(locale);
  return {
    title: t('summary.visits', { count: visits.length }),
    body: t('notifications.messages.visit.grouped', {
      species: namesOf(visits.map(visit => visit.id))(locale),
      time: clock(visits[0]!.startedAt, locale, timeZone),
    }),
  };
};

/** The visit a notification opens, from its address. */
const visitIdOf = (url: string) => Number(url.split('/').at(-1));
/** The species a notification is about, from its key (`type:site:species…`). */
const speciesIdOf = (key: string) => Number(key.split(':')[2]);

/** One text for the new species of a visit, from their notifications. Null when the visit is gone. */
export const groupedSpeciesText = (
  url: string,
  keys: string[],
  locale: Locale,
  timeZone?: string,
): NotificationText | null => {
  const db = useDrizzle();
  const found = db
    .select({ visit: visitTable, site: siteTable })
    .from(visitTable)
    .innerJoin(siteTable, eq(visitTable.siteId, siteTable.id))
    .where(eq(visitTable.id, visitIdOf(url)))
    .get();
  if (!found) return null;
  const { visit, site } = found;
  const rows = db
    .select()
    .from(speciesTable)
    .where(inArray(speciesTable.id, keys.map(speciesIdOf)))
    .all();
  const species = keys.flatMap(key => rows.find(row => row.id === speciesIdOf(key)) ?? []);
  const list = (items: typeof species) =>
    new Intl.ListFormat(locale, { type: 'conjunction' }).format(items.map(item => speciesName(item, locale)));

  const t = translator(locale);
  const body = t(siteVariant('notifications.messages.newSpecies.grouped', isSingleSite()), {
    species: list(species),
    site: site.name,
    time: clock(visit.startedAt, locale, timeZone),
  });
  const rare = species.filter(item => isRareAt(site.id, item.id, visit.startedAt));
  return {
    title: t('notifications.messages.newSpecies.groupedTitle', { count: species.length }),
    body: rare.length ? `${body} ${t('notifications.messages.newSpecies.groupedRare', { species: list(rare) })}` : body,
  };
};

/**
 * True when a species was announced as new by mistake: the visit announced no longer has it (corrected since), or is
 * gone other than by the retention. `startedAt` is the start of the visit that is now the first one of the species: up
 * to the announcement, it is the same visit that changed identifier.
 */
export const isMistaken = (announced: { key: string; url: string; createdAt: Date }, startedAt: Date, now: Date) => {
  if (startedAt <= announced.createdAt) return false;
  const db = useDrizzle();
  const visitId = visitIdOf(announced.url);
  if (db.select({ id: visitTable.id }).from(visitTable).where(eq(visitTable.id, visitId)).get()) {
    return !db
      .select({ id: visitSpeciesTable.speciesId })
      .from(visitSpeciesTable)
      .where(and(eq(visitSpeciesTable.visitId, visitId), eq(visitSpeciesTable.speciesId, speciesIdOf(announced.key))))
      .get();
  }
  const { retentionDays } = getSettings();
  // A day of margin: a visit is announced after it ended.
  return !retentionDays || now.getTime() - announced.createdAt.getTime() < (retentionDays - 1) * DAY;
};

/** Species named in the reminder of visits to review; the others are counted. */
const REVIEW_NAMED = 2;

/** The reminder of visits to review, once a day, when they pile up: species suggested without enough confidence. */
export const reviewDraft = async (now: Date): Promise<NotificationDraft | null> => {
  const rows = useDrizzle()
    .select({ visitId: visitTable.id, species: speciesTable })
    .from(visitSpeciesTable)
    .innerJoin(visitTable, eq(visitSpeciesTable.visitId, visitTable.id))
    .innerJoin(speciesTable, eq(visitSpeciesTable.speciesId, speciesTable.id))
    .where(
      and(
        eq(visitSpeciesTable.reviewed, false),
        isNotNull(visitSpeciesTable.score),
        lt(visitSpeciesTable.score, getSettings().sureSpeciesScore),
        gte(visitTable.startedAt, new Date(now.getTime() - 14 * DAY)),
      ),
    )
    .all();
  const count = new Set(rows.map(row => row.visitId)).size;
  if (count < REVIEW_REMINDER_THRESHOLD) return null;

  // The species the model hesitates on most often come first.
  const bySpecies = [...Map.groupBy(rows, row => row.species.id).values()].sort((a, b) => b.length - a.length);
  const named = bySpecies.slice(0, REVIEW_NAMED).map(([row]) => row!.species);
  const others = bySpecies.length - named.length;

  return {
    type: 'to_review',
    key: `to_review:${now.toISOString().slice(0, 10)}`,
    url: '/visits/review',
    render: locale => {
      const t = translator(locale);
      const names = named.map(species => speciesName(species, locale));
      if (others) names.push(t('notifications.messages.toReview.others', { count: others }));
      return {
        title: t('notifications.messages.toReview.title', { count }),
        body: t('notifications.messages.toReview.body', {
          species: new Intl.ListFormat(locale, { type: 'conjunction' }).format(names),
        }),
      };
    },
  };
};
