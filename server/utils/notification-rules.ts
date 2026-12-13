import { and, eq, gte, isNotNull, lt, lte, ne, or } from 'drizzle-orm';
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
import { siteSpeciesTable, siteTable, speciesTable, visitSpeciesTable, visitTable } from '../database/schema';
import { useDrizzle } from './drizzle';
import { translator } from './i18n';
import { visitRarity } from './seasonal-rarity';
import { getSettings } from './settings';
import { speciesName } from './species';

const DAY = 24 * 3600 * 1000;
/** A rare species coming back after less than this time does not deserve a new message. */
const RARE_REPEAT_DAYS = 7;
/** Older visits no longer trigger anything: the application may have been stopped. */
const LOOKBACK = 3 * 3600 * 1000;

/** What a notification says, in the language of each recipient. */
export type NotificationText = { title: string; body: string };

export type NotificationDraft = {
  type: NotificationType;
  key: string;
  url: string;
  render: (_locale: Locale) => NotificationText;
};

/** A species kept to judge novelty: the model is sure of it, or someone set it by hand. */
const trusted = (sureScore: number) =>
  or(eq(visitSpeciesTable.reviewed, true), gte(visitSpeciesTable.score, sureScore));

/**
 * The notifications that recent, settled visits deserve: no more detections will change them. Each
 * event has a stable key, which avoids notifying it twice even if the visit is recomputed.
 */
export const visitDrafts = (now: Date): NotificationDraft[] => {
  const db = useDrizzle();
  const { sureSpeciesScore, visitGapSeconds } = getSettings();
  const settled = new Date(now.getTime() - (visitGapSeconds + 30) * 1000);

  const candidates = db
    .select({ visit: visitTable, species: speciesTable, site: siteTable })
    .from(visitSpeciesTable)
    .innerJoin(visitTable, eq(visitSpeciesTable.visitId, visitTable.id))
    .innerJoin(speciesTable, eq(visitSpeciesTable.speciesId, speciesTable.id))
    .innerJoin(siteTable, eq(visitTable.siteId, siteTable.id))
    .where(
      and(
        isNotNull(visitTable.endedAt),
        lte(visitTable.endedAt, settled),
        gte(visitTable.endedAt, new Date(now.getTime() - LOOKBACK)),
        trusted(sureSpeciesScore),
      ),
    )
    .all();

  const drafts: NotificationDraft[] = [];
  const claimed = new Set<string>();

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

    const listed = db
      .select()
      .from(siteSpeciesTable)
      .where(and(eq(siteSpeciesTable.siteId, site.id), eq(siteSpeciesTable.speciesId, species.id)))
      .get();
    const hasList = db.select().from(siteSpeciesTable).where(eq(siteSpeciesTable.siteId, site.id)).limit(1).get();
    // Rare: rare in the sector at this time of year (out of its season included), or, without GBIF's months, absent
    // from the local list or rarely observed; never a species chosen by hand.
    const seasonal = visitRarity(site.id, visit.startedAt, [species.id]).get(species.id);
    const isRare =
      listed?.choice !== 'include' &&
      (seasonal ? seasonal.level === 'rare' : !!hasList && (listed?.occurrences ?? 0) < RARE_OCCURRENCES);

    const url = `/visits/${visit.id}`;
    const where = site.name;
    const name = (locale: Locale) => speciesName(species, locale);
    let draft: NotificationDraft | undefined;

    if (previous === null) {
      draft = {
        type: 'new_species',
        key: `new_species:${site.id}:${species.id}`,
        url,
        render: locale => {
          const t = translator(locale);
          return {
            title: t('notifications.messages.newSpecies.title', { species: name(locale) }),
            body: t(isRare ? 'notifications.messages.newSpecies.bodyRare' : 'notifications.messages.newSpecies.body', {
              site: where,
            }),
          };
        },
      };
    } else if (isRare && visit.startedAt.getTime() - previous >= RARE_REPEAT_DAYS * DAY) {
      draft = {
        type: 'rare',
        key: `rare:${site.id}:${species.id}:${visit.startedAt.toISOString().slice(0, 10)}`,
        url,
        render: locale => {
          const t = translator(locale);
          return {
            title: t('notifications.messages.rare.title', { species: name(locale) }),
            body: t('notifications.messages.rare.body', { site: where }),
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
            return {
              title: t('notifications.messages.seasonFirst.title', { species: name(locale) }),
              body: season
                ? t('notifications.messages.seasonFirst.body', {
                    season: t(`notifications.seasons.${season}`),
                    site: where,
                  })
                : t('notifications.messages.seasonFirst.bodyNoSeason', { site: where }),
            };
          },
        };
      } else if (absence >= BACK_AFTER_DAYS * DAY) {
        // Back after an absence, whatever the season.
        const days = Math.floor(absence / DAY);
        draft = {
          type: 'back',
          key: `back:${site.id}:${species.id}:${visit.startedAt.toISOString().slice(0, 10)}`,
          url,
          render: locale => {
            const t = translator(locale);
            return {
              title: t('notifications.messages.back.title', { species: name(locale) }),
              body: t('notifications.messages.back.body', { site: where, days }),
            };
          },
        };
      }
    }

    // Two visits of the same species in the same batch give only one notification.
    if (draft && !claimed.has(draft.key)) {
      claimed.add(draft.key);
      drafts.push(draft);
    }
  }
  return drafts;
};

/** The reminder of visits to review, once a day, when they pile up: species suggested without enough confidence. */
export const reviewDraft = async (now: Date): Promise<NotificationDraft | null> => {
  const count = useDrizzle()
    .selectDistinct({ id: visitTable.id })
    .from(visitSpeciesTable)
    .innerJoin(visitTable, eq(visitSpeciesTable.visitId, visitTable.id))
    .where(
      and(
        eq(visitSpeciesTable.reviewed, false),
        isNotNull(visitSpeciesTable.score),
        lt(visitSpeciesTable.score, getSettings().sureSpeciesScore),
        gte(visitTable.startedAt, new Date(now.getTime() - 14 * DAY)),
      ),
    )
    .all().length;
  if (count < REVIEW_REMINDER_THRESHOLD) return null;
  return {
    type: 'to_review',
    key: `to_review:${now.toISOString().slice(0, 10)}`,
    url: '/visits/review',
    render: locale => {
      const t = translator(locale);
      return {
        title: t('notifications.messages.toReview.title', { count }),
        body: t('notifications.messages.toReview.body'),
      };
    },
  };
};
