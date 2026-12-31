import type { Translate } from './locale';
import { lessRare, rarityAt } from './rarity';
import type { VisitRarity } from './species';
import type { StatsData, StatsVisit } from './stats';

// What stands out among visits (the statistics' title, the evening's notification) and the species of a period.

export type DayWindow = { from: Date; to: Date };

export type SummaryHighlight =
  | { kind: 'new'; species: { id: number; name: string }[] }
  | { kind: 'group'; speciesId: number; name: string; birds: number }
  | { kind: 'top'; speciesId: number; name: string; visits: number };

/** The visits of a day so far: those that started in its window, before `now`. */
const visitsOf = (visits: StatsVisit[], window: DayWindow, now: Date) => {
  const end = Math.min(now.getTime(), window.to.getTime());
  return visits.filter(({ startedAt }) => {
    const at = Date.parse(startedAt);
    return at >= window.from.getTime() && at < end;
  });
};

export type DaySpecies = {
  id: number;
  name: string;
  coverId: string | null;
  /** Visits of the day the species was seen in. */
  visits: number;
  /** Seen for the very first time that day. */
  isNew: boolean;
  /** How common it is that day in the sector of the sites it came to, the least rare one kept. */
  rarity: VisitRarity | null;
};

/** The species of a day, the most seen first. */
export const daySpecies = (
  data: Pick<StatsData, 'species' | 'visits'> & Partial<Pick<StatsData, 'sectors'>>,
  window: DayWindow,
  now = new Date(),
): DaySpecies[] => {
  const counts = new Map<number, number>();
  const sites = new Map<number, Set<number>>();
  for (const { species, siteId } of visitsOf(data.visits, window, now)) {
    for (const id of new Set(species.map(item => item.id))) {
      counts.set(id, (counts.get(id) ?? 0) + 1);
      sites.set(id, (sites.get(id) ?? new Set()).add(siteId));
    }
  }
  // Judged at the middle of the day, around each site it came to.
  const at = new Date((window.from.getTime() + window.to.getTime()) / 2);
  const rarityOf = (id: number) =>
    (data.sectors ?? [])
      .filter(sector => sites.get(id)?.has(sector.siteId))
      .flatMap(sector => rarityAt(sector.species[id] ?? null, sector.totals, at) ?? [])
      .sort(lessRare)[0] ?? null;
  return data.species
    .flatMap(({ id, name, coverId, firstSeenAt }) => {
      const visits = counts.get(id);
      const first = Date.parse(firstSeenAt);
      return visits
        ? [
            {
              id,
              name,
              coverId,
              visits,
              isNew: first >= window.from.getTime() && first < window.to.getTime(),
              rarity: rarityOf(id),
            },
          ]
        : [];
    })
    .sort((a, b) => b.visits - a.visits);
};

/**
 * What stands out among visits: species seen for the very first time since `from`, otherwise the largest group of one
 * species, otherwise the most frequent one.
 */
export const highlightOf = (
  species: StatsData['species'],
  visits: StatsVisit[],
  from: Date,
): SummaryHighlight | null => {
  const names = new Map(species.map(({ id, name }) => [id, name]));
  const counts = new Map<number, number>();
  for (const visit of visits) {
    for (const { id } of visit.species) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  const rank = [...counts].sort((a, b) => b[1] - a[1]);
  const newcomers = rank.flatMap(([id]) => {
    const first = species.find(item => item.id === id)?.firstSeenAt;
    return first && Date.parse(first) >= from.getTime() ? [{ id, name: names.get(id)! }] : [];
  });
  if (newcomers.length) return { kind: 'new', species: newcomers };
  // The largest group of one species.
  const biggest = visits
    .flatMap(visit => visit.species)
    .reduce<{ id: number; birds: number } | null>(
      (best, item) => (item.birds > (best?.birds ?? 1) ? item : best),
      null,
    );
  if (biggest) return { kind: 'group', speciesId: biggest.id, name: names.get(biggest.id)!, birds: biggest.birds };
  const [topId, topVisits] = rank[0] ?? [];
  return topId === undefined ? null : { kind: 'top', speciesId: topId, name: names.get(topId)!, visits: topVisits! };
};

/** What stands out in a day, as a title, in the language of `t`. */
export const dayHeadline = (
  { visits, highlight }: { visits: number; highlight: SummaryHighlight | null },
  t: Translate,
) => {
  if (!visits) return t('summary.none');
  if (highlight?.kind === 'new') {
    return highlight.species.length === 1
      ? t('summary.headline.new', { name: highlight.species[0]!.name })
      : t('summary.headline.newSeveral', { count: highlight.species.length });
  }
  if (highlight?.kind === 'group') return t('summary.headline.group', { name: highlight.name, birds: highlight.birds });
  if (highlight) return t('summary.headline.top', { name: highlight.name });
  return t('summary.visits', { count: visits });
};
