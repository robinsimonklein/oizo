import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import gbif from '../../server/database/gbif.json';
import { siteTable } from '../../server/database/schema';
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
import { MIN_MONTH_TOTAL, rarityLevel, seasonalRarity, seasonalShare } from '../../server/utils/seasonal-rarity';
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

  it('dit courante une espèce bien observée ce mois-là, rare hors de sa saison', async () => {
    answerGbif(
      { 'Pinson du Nord': 40, 'Mésange charbonnière': 1200 },
      {
        totals,
        species: { 'Pinson du Nord': winter(10), 'Mésange charbonnière': Array(12).fill(100) },
      },
    );
    const site = newSite();
    await refreshSiteSpecies(site);
    const id = (name: string) => listSiteSpecies(site, 'fr').find(item => item.name === name)!.id;
    const ids = [id('Pinson du Nord'), id('Mésange charbonnière'), id('Grand-duc d’Europe')];

    const december = seasonalRarity(site, new Date(2026, 11, 15), ids);
    expect(december.get(ids[0]!)).toEqual({ level: 'common', share: expect.closeTo(0.01) });
    expect(december.get(ids[1]!)?.level).toBe('common');
    // Never seen around the site.
    expect(december.get(ids[2]!)).toEqual({ level: 'rare', share: 0 });

    expect(seasonalRarity(site, new Date(2026, 6, 15), ids).get(ids[0]!)).toEqual({ level: 'rare', share: 0 });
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
    expect(seasonalRarity(site, new Date(2026, 11, 15), [1]).size).toBe(0);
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
