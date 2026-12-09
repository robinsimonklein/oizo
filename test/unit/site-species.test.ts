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
  refreshSiteSpecies,
  setSiteSpecies,
  updateSpeciesIfMoved,
} from '../../server/utils/site-species';
import { seedSpecies } from '../../server/utils/species';
import { classOf, emptyDatabase } from '../helpers';

const keyOf = (frenchName: string) => (gbif as Record<string, number>)[species[classOf(frenchName)]!.en]!;

// What GBIF answers around the site: each species' GBIF key and its number of observations.
const answerGbif = (counts: Record<string, number>) =>
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      Response.json({
        facets: [{ counts: Object.entries(counts).map(([name, count]) => ({ name: String(keyOf(name)), count })) }],
      }),
    ),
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
