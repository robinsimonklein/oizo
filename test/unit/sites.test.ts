import { beforeEach, describe, expect, it } from 'vitest';
import { siteTable } from '../../server/database/schema';
import { useDrizzle } from '../../server/utils/drizzle';
import { ingestDetection } from '../../server/utils/ingest';
import { assignCamera, deleteSite, listSites, siteParam } from '../../server/utils/sites';
import { detection, emptyDatabase } from '../helpers';

const newSite = (name: string) =>
  useDrizzle().insert(siteTable).values({ name, type: 'nestbox', createdAt: new Date() }).returning().get().id;

beforeEach(() => {
  emptyDatabase();
  ingestDetection(detection('a', 0, 10));
});

describe('sites et caméras', () => {
  it('liste les sites avec leurs caméras et leurs visites', async () => {
    expect(await listSites()).toEqual([
      {
        id: expect.any(Number),
        name: 'Mangeoire',
        type: 'feeder',
        cameras: [expect.objectContaining({ frigateName: 'mangeoire' })],
        visits: 1,
        latitude: null,
        longitude: null,
        speciesFetchedAt: null,
        allowedSpecies: expect.any(Number),
        weatherStation: null,
      },
    ]);
  });

  it('range une caméra connue ou nouvelle sur un site', async () => {
    const nestbox = newSite('Nichoir du fond');
    assignCamera('mangeoire', nestbox);
    assignCamera('nichoir', nestbox);

    const sites = await listSites();
    expect(sites.find(site => site.id === nestbox)?.cameras.map(camera => camera.frigateName)).toEqual([
      'mangeoire',
      'nichoir',
    ]);
    // Past visits stay on the old site.
    expect(sites.find(site => site.name === 'Mangeoire')).toMatchObject({ cameras: [], visits: 1 });
  });

  it('ne supprime qu’un site vide', async () => {
    const [feeder] = await listSites();
    expect(await deleteSite(feeder!.id)).toBe(false);
    expect(await deleteSite(newSite('Vide'))).toBe(true);
  });

  it('lit le site demandé', () => {
    expect(siteParam({ site: '3' })).toBe(3);
    expect(siteParam({})).toBeUndefined();
    expect(siteParam({ site: 'tous' })).toBeUndefined();
  });
});
