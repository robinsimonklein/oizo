import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import gbif from '../../server/database/gbif.json';
import { siteTable, visitSpeciesTable, visitTable } from '../../server/database/schema';
import species from '../../server/database/species.json';
import { translator } from '../../server/utils/i18n';
import { useDrizzle } from '../../server/utils/drizzle';
import { ALL_CLASSES } from '../../server/utils/prediction';
import {
  allowedClasses,
  listSiteSpecies,
  MIN_OCCURRENCES,
  refreshMissingMonths,
  refreshSiteSpecies,
  setSiteSpecies,
  updateSpeciesIfMoved,
} from '../../server/utils/site-species';
import { monthlyPresence, seenSpeciesRarity, visitRarity } from '../../server/utils/seasonal-rarity';
import { MIN_MONTH_TOTAL, rarityLevel, seasonalShare } from '../../shared/utils/rarity';
import { seedSpecies } from '../../server/utils/species';
import { classOf, emptyDatabase } from '../helpers';

const keyOf = (frenchName: string) => (gbif as Record<string, number>)[species[classOf(frenchName)]!.en]!;

const answer = (counts: Record<string, number>, total: number) =>
  Response.json({
    count: total,
    facets: [{ counts: Object.entries(counts).map(([name, count]) => ({ name: String(keyOf(name)), count })) }],
  });

/**
 * What GBIF answers around the site: each species' GBIF key and its number of observations over the years, and month
 * by month if `monthly` gives them (January first) with every bird observation of each month (`totals`).
 */
const answerGbif = (
  counts: Record<string, number>,
  monthly: { totals: number[]; species: Record<string, number[]> } = { totals: Array(12).fill(0), species: {} },
) =>
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: URL) => {
      const month = Number(url.searchParams.get('month'));
      if (!month) return answer(counts, 0);
      const own = Object.entries(monthly.species).map(([name, months]) => [name, months[month - 1]!] as const);
      return answer(Object.fromEntries(own.filter(([, count]) => count > 0)), monthly.totals[month - 1]!);
    }),
  );

const newSite = (position = { latitude: 53.29, longitude: 7.75 }) =>
  useDrizzle()
    .insert(siteTable)
    .values({ name: 'Mangeoire', type: 'feeder', ...position, createdAt: new Date() })
    .returning()
    .get().id;

const idOfSpecies = (siteId: number) => (name: string) =>
  listSiteSpecies(siteId, 'fr').find(item => item.name === name)!.id;

// A settled visit of the species on the site.
const visitOf = (siteId: number, speciesId: number) => {
  const startedAt = new Date(2026, 11, 1);
  const visitId = useDrizzle()
    .insert(visitTable)
    .values({ siteId, startedAt, endedAt: startedAt })
    .returning()
    .get().id;
  useDrizzle().insert(visitSpeciesTable).values({ visitId, speciesId, birds: 1, detections: 1, reviewed: false }).run();
};

const allowedNames = (siteId: number) =>
  listSiteSpecies(siteId, 'fr')
    .filter(item => item.allowed)
    .map(item => item.name);

beforeEach(() => {
  emptyDatabase();
  seedSpecies();
});

afterEach(() => vi.unstubAllGlobals());

describe('espèces d’un site', () => {
  it('autorise toutes les espèces du modèle tant que le site n’a pas de position', () => {
    const site = newSite({ latitude: null, longitude: null } as never);

    expect([...allowedClasses(site)].sort()).toEqual([...ALL_CLASSES].sort());
    expect(allowedNames(site)).toContain('Moineau cisalpin');
  });

  it('ne retient que les espèces bien observées alentour', async () => {
    answerGbif({ 'Moineau domestique': 1059, 'Pie bavarde': MIN_OCCURRENCES, 'Moineau cisalpin': 2 });
    const site = newSite();

    await refreshSiteSpecies(site);

    expect(allowedNames(site)).toEqual(['Moineau domestique', 'Pie bavarde']);
    expect(allowedClasses(site)).toEqual(
      expect.arrayContaining([classOf('Moineau domestique'), classOf('Pie bavarde')]),
    );
    expect(allowedClasses(site)).not.toContain(classOf('Moineau cisalpin'));
  });

  it('garde les choix faits à la main quand la liste change', async () => {
    answerGbif({ 'Moineau domestique': 1059, 'Pie bavarde': 300 });
    const site = newSite();
    await refreshSiteSpecies(site);

    setSiteSpecies(site, listSiteSpecies(site, 'fr').find(item => item.name === 'Pie bavarde')!.id, false);
    setSiteSpecies(site, listSiteSpecies(site, 'fr').find(item => item.name === 'Grand-duc d’Europe')!.id, true);
    await refreshSiteSpecies(site);

    expect(allowedNames(site)).toEqual(['Grand-duc d’Europe', 'Moineau domestique']);
  });

  it('efface le choix qui revient à celui de GBIF', async () => {
    answerGbif({ 'Pie bavarde': 300 });
    const site = newSite();
    await refreshSiteSpecies(site);
    const pie = listSiteSpecies(site, 'fr').find(item => item.name === 'Pie bavarde')!.id;

    setSiteSpecies(site, pie, false);
    setSiteSpecies(site, pie, true);

    expect(listSiteSpecies(site, 'fr').find(item => item.id === pie)).toMatchObject({ choice: null, allowed: true });
  });

  it('revient à toutes les espèces du modèle si GBIF ne répond pas après un déplacement', async () => {
    answerGbif({ 'Pie bavarde': 300 });
    const site = newSite();
    await refreshSiteSpecies(site);

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('', { status: 503 })),
    );
    const moved = { id: site, latitude: 48.85, longitude: 2.35 };
    useDrizzle().update(siteTable).set(moved).where(eq(siteTable.id, site)).run();

    expect(await updateSpeciesIfMoved({ latitude: 53.29, longitude: 7.75 }, moved, translator('fr'))).toContain(
      'GBIF ne répond pas',
    );
    expect([...allowedClasses(site)].sort()).toEqual([...ALL_CLASSES].sort());
  });
});

describe('rareté d’une espèce selon la saison', () => {
  // Some 1,000 bird observations each month around the site.
  const totals = Array(12).fill(1000);
  const winter = (count: number) => [count, count, 0, 0, 0, 0, 0, 0, 0, 0, count, count];

  it('dit à la date d’une visite si une espèce est courante, ou rare hors de sa saison', async () => {
    answerGbif(
      { 'Pinson du Nord': 40, 'Mésange charbonnière': 1200 },
      { totals, species: { 'Pinson du Nord': winter(10), 'Mésange charbonnière': Array(12).fill(100) } },
    );
    const site = newSite();
    await refreshSiteSpecies(site);
    const ids = ['Pinson du Nord', 'Mésange charbonnière', 'Grand-duc d’Europe'].map(idOfSpecies(site));

    const december = visitRarity(site, new Date(2026, 11, 15), ids);
    expect(december.get(ids[0]!)).toEqual({ level: 'common', share: expect.closeTo(0.01), outOfSeason: false });
    expect(december.get(ids[1]!)?.level).toBe('common');
    // Never seen around the site: rare all year, not just out of season.
    expect(december.get(ids[2]!)).toEqual({ level: 'rare', share: 0, outOfSeason: false });

    // Seen 40 times out of 12,000 over the year: uncommon, so July's rarity is its own, not a matter of season.
    expect(visitRarity(site, new Date(2026, 6, 15), ids).get(ids[0]!)).toMatchObject({
      level: 'rare',
      outOfSeason: false,
    });
  });

  it('dit hors saison une espèce courante sur l’année mais pas à ce moment', async () => {
    answerGbif({ 'Pinson du Nord': 400 }, { totals, species: { 'Pinson du Nord': winter(100) } });
    const site = newSite();
    await refreshSiteSpecies(site);
    const id = idOfSpecies(site)('Pinson du Nord');

    expect(visitRarity(site, new Date(2026, 6, 15), [id]).get(id)).toEqual({
      level: 'rare',
      share: 0,
      outOfSeason: true,
    });
    expect(monthlyPresence(site, id)?.map(month => month?.level)).toEqual([
      'common',
      'common',
      'rare',
      'rare',
      'rare',
      'rare',
      'rare',
      'rare',
      'rare',
      'rare',
      'common',
      'common',
    ]);
  });

  it('juge chaque site autour de sa propre position, et garde celui où l’espèce est le moins rare', async () => {
    // Common around the first site, rare around the second, far away.
    answerGbif({ 'Pinson du Nord': 400 }, { totals, species: { 'Pinson du Nord': Array(12).fill(100) } });
    const near = newSite();
    await refreshSiteSpecies(near);
    answerGbif(
      { 'Pinson du Nord': 1 },
      { totals, species: { 'Pinson du Nord': [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] } },
    );
    const far = newSite({ latitude: -33.9, longitude: 18.4 });
    await refreshSiteSpecies(far);
    const id = idOfSpecies(near)('Pinson du Nord');
    visitOf(far, id);

    expect(seenSpeciesRarity().get(id)).toMatchObject({ level: 'rare', siteId: far });
    visitOf(near, id);
    expect(seenSpeciesRarity().get(id)).toMatchObject({ level: 'common', siteId: near });
    expect(seenSpeciesRarity(far).get(id)).toMatchObject({ level: 'rare', siteId: far });
  });

  it('redemande à GBIF les mois d’un site placé qui ne les a pas', async () => {
    answerGbif({ 'Pinson du Nord': 40 }, { totals, species: { 'Pinson du Nord': winter(10) } });
    const placed = newSite();
    const unplaced = newSite({ latitude: null, longitude: null } as never);

    expect(await refreshMissingMonths()).toEqual([]);

    const totalsOf = (id: number) =>
      useDrizzle().select().from(siteTable).where(eq(siteTable.id, id)).get()?.monthTotals;
    expect(totalsOf(placed)).toEqual(totals);
    expect(totalsOf(unplaced)).toBeNull();
    // Already there: GBIF is not asked again.
    vi.mocked(fetch).mockClear();
    await refreshMissingMonths();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('ne dit rien tant que GBIF n’a pas donné les mois', () => {
    const site = newSite();
    expect(visitRarity(site, new Date(2026, 11, 15), [1]).size).toBe(0);
    expect(seenSpeciesRarity().size).toBe(0);
  });

  it('mêle le mois voisin vers les bords du mois', () => {
    // Seen in March only: the 31st of March is halfway to April, the 15th is March alone.
    const months = [0, 0, 10, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    expect(seasonalShare(months, totals, new Date(2026, 2, 16, 12))).toBeCloseTo(0.01, 4);
    expect(seasonalShare(months, totals, new Date(2026, 2, 31, 23, 59))).toBeCloseTo(0.005, 3);
    expect(seasonalShare(months, totals, new Date(2026, 3, 1))).toBeCloseTo(0.005, 3);
  });

  it('ne dit rien d’un mois trop peu observé', () => {
    const sparse = Array(12).fill(MIN_MONTH_TOTAL - 1);
    expect(seasonalShare([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1], sparse, new Date(2026, 5, 15))).toBeNull();
  });

  it('range les parts en trois niveaux', () => {
    expect(rarityLevel(0.05)).toBe('common');
    expect(rarityLevel(0.001)).toBe('uncommon');
    expect(rarityLevel(0.0001)).toBe('rare');
  });
});
