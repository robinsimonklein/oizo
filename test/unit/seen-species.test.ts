import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  detectionTable,
  inaturalistObservationTable,
  siteTable,
  speciesTable,
  weatherTable,
} from '../../server/database/schema';
import { useDrizzle } from '../../server/utils/drizzle';
import { ingestDetection } from '../../server/utils/ingest';
import { findSeenSpecies, listSeenSpecies } from '../../server/utils/seen-species';
import { fetchWikidata, speciesInfo, speciesTraits } from '../../server/utils/species-info';
import { sunDay } from '../../shared/utils/sun';
import { DIETS, HABITATS } from '../../shared/utils/species';
import traits from '../../server/database/traits.json';
import { seedSpecies } from '../../server/utils/species';
import { at, detection, emptyDatabase, identifyAs } from '../helpers';
import { eq } from 'drizzle-orm';

const idOf = (englishName: string) =>
  useDrizzle().select().from(speciesTable).where(eq(speciesTable.englishName, englishName)).get()!.id;

// An identified detection, in its own visit.
const seen = (id: string, from: number, englishName: string, score: number) => {
  ingestDetection(detection(id, from, from + 10));
  identifyAs(id, idOf(englishName), score);
};

beforeEach(() => {
  emptyDatabase();
  seedSpecies();
  seen('a', 0, 'Eurasian magpie', 0.8);
  seen('b', 500, 'Eurasian magpie', 0.95);
  seen('c', 1000, 'European robin', 0.5);
  ingestDetection(detection('d', 2000, 2010));
});

describe('carnet', () => {
  it('liste les espèces vues, les plus fréquentes d’abord', () => {
    expect(listSeenSpecies(undefined, undefined, 'fr')).toMatchObject([
      {
        name: 'Pie bavarde',
        visits: 2,
        sure: true,
        coverId: 'b',
        firstSeen: at(0).toISOString(),
        lastSeen: at(500).toISOString(),
      },
      { name: 'Rougegorge familier', visits: 1, sure: false, coverId: 'c' },
    ]);
    expect(listSeenSpecies().map(species => species.name)).toEqual(['Eurasian magpie', 'European robin']);
  });

  it('détaille une espèce avec ses visites et ses images', () => {
    const species = findSeenSpecies(idOf('Eurasian magpie'));

    expect(species?.history).toHaveLength(2);
    expect(species?.gallery.map(image => image.detectionId)).toEqual(['b', 'a']);
  });

  it('montre d’abord les meilleures photos des oiseaux sûrs', () => {
    seen('e', 1500, 'Eurasian magpie', 0.4);
    const score = (id: string, photoScore: number) =>
      useDrizzle().update(detectionTable).set({ photoScore }).where(eq(detectionTable.id, id)).run();
    score('a', 30);
    score('b', 10);
    // The best photo, but the bird may be another species.
    score('e', 50);

    expect(findSeenSpecies(idOf('Eurasian magpie'))?.gallery.map(image => image.detectionId)).toEqual(['a', 'b', 'e']);
    expect(listSeenSpecies()[0]?.coverId).toBe('a');
  });

  it('gives the observations of its birds on iNaturalist, as they are named now', () => {
    const magpie = idOf('Eurasian magpie');
    const robin = idOf('European robin');
    const send = (observationId: number, detectionId: string) =>
      useDrizzle()
        .insert(inaturalistObservationTable)
        .values({ observationId, detectionId, speciesId: magpie, sentAt: at(3000) })
        .run();
    send(1, 'a');
    send(2, 'b');
    // Sent as a magpie, corrected to a robin since.
    send(3, 'c');

    expect(findSeenSpecies(magpie)?.observations).toEqual([2, 1]);
    expect(findSeenSpecies(robin)?.observations).toEqual([3]);
    const [site] = useDrizzle().select().from(siteTable).all();
    expect(findSeenSpecies(magpie, site!.id)?.observations).toEqual([2, 1]);
  });

  it('ignore une espèce jamais venue', () => {
    expect(findSeenSpecies(idOf('Great tit'))).toBeUndefined();
  });
});

describe('image épinglée', () => {
  it('remplace la mieux reconnue, dans la liste comme dans la fiche', () => {
    const id = idOf('Eurasian magpie');
    useDrizzle().update(speciesTable).set({ coverDetectionId: 'a' }).where(eq(speciesTable.id, id)).run();

    expect(listSeenSpecies()[0]?.coverId).toBe('a');
    expect(findSeenSpecies(id)?.pinnedId).toBe('a');
  });

  it('est oubliée si l’image a disparu', () => {
    const id = idOf('Eurasian magpie');
    useDrizzle().update(speciesTable).set({ coverDetectionId: 'disparue' }).where(eq(speciesTable.id, id)).run();

    expect(listSeenSpecies()[0]?.coverId).toBe('b');
    expect(findSeenSpecies(id)?.pinnedId).toBeNull();
  });
});

describe('habitudes', () => {
  it('ne dit rien sans position ni météo', () => {
    expect(findSeenSpecies(idOf('Eurasian magpie'))?.habits).toEqual({
      afterSunrise: null,
      temperature: null,
      wet: null,
    });
  });

  it('situe la première visite du jour et compte celles sous la pluie', () => {
    const db = useDrizzle();
    db.update(siteTable).set({ latitude: 47.9, longitude: 7.2 }).run();
    const siteId = db.select().from(siteTable).get()!.id;
    // The hour of the first visit, then the one of a third visit, in the rain.
    seen('e', 3600, 'Eurasian magpie', 0.9);
    db.insert(weatherTable)
      .values([
        { siteId, time: at(0), temperature: 2, precipitation: 0, snowfall: 0 },
        { siteId, time: at(3600), temperature: 6, precipitation: 0.4, snowfall: 0 },
      ])
      .run();

    const { sunrise } = sunDay(at(0), 47.9, 7.2)!;
    expect(findSeenSpecies(idOf('Eurasian magpie'))?.habits).toEqual({
      afterSunrise: Math.round((at(0).getTime() - sunrise.getTime()) / 60_000),
      temperature: { min: 2, max: 6 },
      wet: { visits: 1, total: 3, snow: false },
    });
  });
});

describe('repères', () => {
  it('a des traits pour les espèces courantes, tous traduits', () => {
    expect(speciesTraits('Eurasian blue tit')).toMatchObject({ trophicNiche: 'Invertivore', migration: 1 });
    for (const trait of Object.values(traits)) {
      if (trait.trophicNiche) expect(DIETS[trait.trophicNiche], trait.trophicNiche).toBeDefined();
      if (trait.habitat) expect(HABITATS[trait.habitat], trait.habitat).toBeDefined();
    }
  });
});

describe('sources ouvertes', () => {
  const binding = (values: Record<string, string>) =>
    Object.fromEntries(Object.entries(values).map(([key, value]) => [key, { value }]));
  const wikidata = {
    results: {
      bindings: [
        binding({
          item: 'http://www.wikidata.org/entity/Q25404',
          status: 'http://www.wikidata.org/entity/Q211005',
          wingspan: '0.18',
          length: '0.12',
          article: 'https://fr.wikipedia.org/wiki/M%C3%A9sange_bleue',
        }),
        binding({ item: 'http://www.wikidata.org/entity/Q25404', wingspan: '0.2' }),
      ],
    },
  };
  const wikipedia = {
    query: {
      pages: { 1: { extract: 'La Mésange bleue…', thumbnail: { source: 'https://upload.example/mesange.jpg' } } },
    },
  };

  afterEach(() => vi.unstubAllGlobals());

  it('lit le statut UICN et les mesures de Wikidata', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json(wikidata)),
    );

    expect(await fetchWikidata('Cyanistes caeruleus')).toEqual({
      iucnStatus: 'LC',
      lengthCm: 12,
      wingspanCm: 20,
      wikipediaUrl: 'https://fr.wikipedia.org/wiki/M%C3%A9sange_bleue',
    });
  });

  it('lit Wikipédia dans la langue demandée, avec une fiche par langue', async () => {
    const fetch = vi.fn(async (url: URL) => Response.json(url.hostname.includes('wikidata') ? wikidata : wikipedia));
    vi.stubGlobal('fetch', fetch);
    const id = idOf('Eurasian magpie');

    await speciesInfo(id, 'fr', at(0));
    await speciesInfo(id, 'en', at(0));
    // One sheet per language: two readings each.
    expect(fetch).toHaveBeenCalledTimes(4);
    expect(decodeURIComponent(String(fetch.mock.calls[0]![0]))).toContain('<https://fr.wikipedia.org/>');
    expect(decodeURIComponent(String(fetch.mock.calls[2]![0]))).toContain('<https://en.wikipedia.org/>');

    await speciesInfo(id, 'en', at(3600));
    expect(fetch).toHaveBeenCalledTimes(4);
  });

  it('garde la fiche un mois, et la dernière version connue en cas de panne', async () => {
    const fetch = vi.fn(async (url: URL) => Response.json(url.hostname.includes('wikidata') ? wikidata : wikipedia));
    vi.stubGlobal('fetch', fetch);
    const id = idOf('Eurasian magpie');

    expect(await speciesInfo(id, 'fr', at(0))).toMatchObject({ iucnStatus: 'LC', extract: 'La Mésange bleue…' });
    await speciesInfo(id, 'fr', at(3600));
    expect(fetch).toHaveBeenCalledTimes(2);

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('', { status: 503 })),
    );
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await speciesInfo(id, 'fr', new Date(at(0).getTime() + 40 * 24 * 3600 * 1000))).toMatchObject({
      iucnStatus: 'LC',
    });
  });
});
