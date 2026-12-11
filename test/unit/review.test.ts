import { and, eq, isNull } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { detectionTable, speciesTable } from '../../server/database/schema';
import { useDrizzle } from '../../server/utils/drizzle';
import { ingestDetection } from '../../server/utils/ingest';
import { reviewDetection, reviewVisit, suggestSpecies } from '../../server/utils/review';
import { listSeenSpecies } from '../../server/utils/seen-species';
import { findVisits } from '../../server/utils/visit';
import { seedSpecies } from '../../server/utils/species';
import { at, detection, emptyDatabase, visits } from '../helpers';

const subLabels: unknown[] = [];
const idOf = (frenchName: string) =>
  useDrizzle().select().from(speciesTable).where(eq(speciesTable.frenchName, frenchName)).get()!.id;

// What identification leaves behind: the model's species on the detection (unless set by hand), then a grouping.
const identify = (id: string, frenchName: string, score: number) => {
  useDrizzle()
    .update(detectionTable)
    .set({ speciesId: idOf(frenchName), speciesScore: score })
    .where(and(eq(detectionTable.id, id), isNull(detectionTable.reviewedAt)))
    .run();
};
const stored = (id: string) => useDrizzle().select().from(detectionTable).where(eq(detectionTable.id, id)).get()!;

beforeEach(() => {
  emptyDatabase();
  seedSpecies();
  subLabels.length = 0;
  vi.stubGlobal('fetch', async (_: URL, init: RequestInit) => {
    subLabels.push(JSON.parse(String(init.body)));
    return new Response('{}');
  });
  ingestDetection(detection('a', 0, 10));
  identify('a', 'Pie bavarde', 0.55);
  ingestDetection(detection('a', 0, 10));
  // The correction happens 15 s after the start: what starts later is not part of it.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(at(15));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('correction d’une visite', () => {
  it('remplace l’espèce, la reporte sur ses détections et l’écrit dans Frigate', async () => {
    const [visit] = await visits();

    expect(await reviewVisit(visit!.id, idOf('Geai des chênes'))).toBe(true);

    expect(await visits()).toMatchObject([{ id: visit!.id, species: 'Geai des chênes', score: null }]);
    // The model's score was for another species.
    expect(stored('a')).toMatchObject({ speciesId: idOf('Geai des chênes'), speciesScore: null });
    expect(stored('a').reviewedAt).not.toBeNull();
    // Frigate's sub-label is in a stable language, whoever reviews.
    expect(subLabels).toEqual([{ subLabel: 'Eurasian jay', subLabelScore: 1 }]);
  });

  it('résiste aux détections et identifications suivantes', async () => {
    const [visit] = await visits();
    await reviewVisit(visit!.id, idOf('Geai des chênes'));

    ingestDetection(detection('b', 20, 30));
    identify('b', 'Pie bavarde', 0.6);
    ingestDetection(detection('b', 20, 30));

    // The hesitant identification of another species stays apart, to review.
    expect(await visits()).toMatchObject([
      { id: visit!.id, species: 'Geai des chênes', detections: ['a'] },
      { species: 'Pie bavarde', detections: ['b'] },
    ]);
  });

  it('vaut pour les détections déjà là, même identifiées après', async () => {
    ingestDetection(detection('b', 12, 14));
    const [visit] = await visits();
    await reviewVisit(visit!.id, idOf('Geai des chênes'));

    identify('b', 'Pie bavarde', 0.95);
    ingestDetection(detection('b', 12, 14));

    expect(await visits()).toMatchObject([{ species: 'Geai des chênes', detections: ['a', 'b'] }]);
  });

  it('laisse une autre espèce sûre ouvrir sa propre visite', async () => {
    const [visit] = await visits();
    await reviewVisit(visit!.id, idOf('Geai des chênes'));

    ingestDetection(detection('b', 20, 30));
    identify('b', 'Pie bavarde', 0.95);
    ingestDetection(detection('b', 20, 30));

    expect(await visits()).toMatchObject([{ species: 'Geai des chênes' }, { species: 'Pie bavarde' }]);
  });

  it('compte l’espèce confirmée comme sûre dans le carnet', async () => {
    expect(listSeenSpecies(undefined, undefined, 'fr')).toMatchObject([{ sure: false }]);

    const [visit] = await visits();
    await reviewVisit(visit!.id, idOf('Pie bavarde'));

    expect(listSeenSpecies(undefined, undefined, 'fr')).toMatchObject([
      { name: 'Pie bavarde', sure: true, coverId: 'a' },
    ]);
    expect(listSeenSpecies(undefined, undefined, 'en')).toMatchObject([{ name: 'Eurasian magpie' }]);
    expect(await visits()).toMatchObject([{ score: 0.55 }]);
  });

  it('laisse de côté un oiseau que le modèle voyait d’une autre espèce', async () => {
    // Two hesitant birds at the same time: together, for lack of better.
    ingestDetection(detection('b', 5, 12));
    identify('b', 'Geai des chênes', 0.5);
    ingestDetection(detection('b', 5, 12));
    const [visit] = await visits();
    expect(visit).toMatchObject({ species: 'Pie bavarde', detections: ['a', 'b'] });

    await reviewVisit(visit!.id, idOf('Pie bavarde'));

    expect(stored('b')).toMatchObject({ speciesId: idOf('Geai des chênes'), reviewedAt: null });
    expect(subLabels).toEqual([{ subLabel: 'Eurasian magpie', subLabelScore: 1 }]);
    expect(await visits()).toMatchObject([
      { id: visit!.id, species: 'Pie bavarde', detections: ['a'] },
      { species: 'Geai des chênes', detections: ['b'] },
    ]);
  });

  it('vaut aussi pour le même oiseau suivi à nouveau par Frigate, pris pour une autre espèce', async () => {
    // The magpie was lost by Frigate then tracked again: the model hesitated on the first part, magpie among its guesses.
    ingestDetection(detection('b', -20, 3));
    useDrizzle()
      .update(detectionTable)
      .set({
        speciesId: idOf('Choucas des tours'),
        speciesScore: 0.51,
        alternatives: [
          { speciesId: idOf('Choucas des tours'), score: 0.51 },
          { speciesId: idOf('Pie bavarde'), score: 0.34 },
        ],
      })
      .where(eq(detectionTable.id, 'b'))
      .run();
    identify('a', 'Pie bavarde', 0.9);
    ingestDetection(detection('b', -20, 3));
    const [visit] = await visits();
    expect(visit).toMatchObject({ species: 'Pie bavarde', detections: ['b', 'a'] });

    await reviewVisit(visit!.id, idOf('Pie bavarde'));

    expect(stored('b')).toMatchObject({ speciesId: idOf('Pie bavarde'), speciesScore: null });
    expect(await visits()).toMatchObject([{ id: visit!.id, species: 'Pie bavarde', detections: ['b', 'a'] }]);
  });

  it('refuse une visite ou une espèce inconnue', async () => {
    expect(await reviewVisit(999, idOf('Pie bavarde'))).toBe(false);
    expect(await reviewVisit((await visits())[0]!.id, 999_999)).toBe(false);
  });
});

describe('correction d’un oiseau', () => {
  it('l’envoie dans la visite de son espèce, et l’écrit dans Frigate', async () => {
    ingestDetection(detection('b', 5, 12));
    ingestDetection(detection('b', 5, 12));
    const [visit] = await visits();
    expect(visit).toMatchObject({ detections: ['a', 'b'] });

    const moved = await reviewDetection('b', idOf('Geai des chênes'));

    const after = await visits();
    expect(after).toMatchObject([
      { species: 'Pie bavarde', detections: ['a'] },
      { species: 'Geai des chênes', detections: ['b'] },
    ]);
    expect(moved).toEqual({ visitId: after[1]!.id });
    expect(stored('b')).toMatchObject({ speciesId: idOf('Geai des chênes'), speciesScore: null });
    expect(subLabels).toEqual([{ subLabel: 'Eurasian jay', subLabelScore: 1 }]);
  });

  it('le sort d’une visite revue d’une autre espèce', async () => {
    ingestDetection(detection('b', 5, 12));
    ingestDetection(detection('b', 5, 12));
    const [visit] = await visits();
    await reviewVisit(visit!.id, idOf('Pie bavarde'));

    await reviewDetection('b', idOf('Geai des chênes'));

    expect(await visits()).toMatchObject([
      { id: visit!.id, species: 'Pie bavarde', detections: ['a'] },
      { species: 'Geai des chênes', detections: ['b'] },
    ]);
  });

  it('refuse une détection ou une espèce inconnue', async () => {
    expect(await reviewDetection('z', idOf('Pie bavarde'))).toBeUndefined();
    expect(await reviewDetection('a', 999_999)).toBeUndefined();
  });
});

describe('file « à vérifier »', () => {
  it('propose les visites incertaines, plus celles une fois revues', async () => {
    expect((await findVisits({ toReview: true }, 'fr')).map(visit => visit.species)).toEqual(['Pie bavarde']);

    const [visit] = await visits();
    await reviewVisit(visit!.id, idOf('Pie bavarde'));
    expect(await findVisits({ toReview: true }, 'fr')).toEqual([]);
  });

  it('laisse de côté les visites sûres ou sans espèce', async () => {
    ingestDetection(detection('b', 300, 310));
    identify('b', 'Geai des chênes', 0.9);
    ingestDetection(detection('b', 300, 310));
    ingestDetection(detection('c', 600, 610));

    const toReview = await findVisits({ toReview: true }, 'fr');
    expect(toReview.map(visit => visit.species)).toEqual(['Pie bavarde']);
    expect(toReview[0]!.toReview).toBe(true);
    expect(await findVisits(undefined, 'fr')).toHaveLength(3);
  });

  it('ajoute les visites restées sans espèce une fois l’identification passée', async () => {
    ingestDetection(detection('c', 600, 610));
    useDrizzle().update(detectionTable).set({ identifiedAt: new Date() }).where(eq(detectionTable.id, 'c')).run();
    ingestDetection(detection('c', 600, 610));

    expect((await findVisits({ toReview: true }, 'fr')).map(visit => visit.species)).toEqual([null, 'Pie bavarde']);
  });
});

describe('espèces proposées pour corriger', () => {
  it('reprend celles des détections, puis les habituées du site, sans l’espèce actuelle', async () => {
    ingestDetection(detection('b', 12, 20));
    identify('b', 'Geai des chênes', 0.3);
    ingestDetection(detection('b', 12, 20));
    ingestDetection(detection('c', 300, 310));
    identify('c', 'Mésange charbonnière', 0.9);
    ingestDetection(detection('c', 300, 310));

    const [visit] = await visits();
    expect((await suggestSpecies(visit!.id, 4, 'fr'))?.map(item => item.name)).toEqual([
      'Geai des chênes',
      'Mésange charbonnière',
    ]);
    expect(await suggestSpecies(999)).toBeUndefined();
  });

  it('classe d’abord les autres propositions du modèle, avec leur meilleur score', async () => {
    ingestDetection(detection('b', 12, 20));
    identify('b', 'Pie bavarde', 0.6);
    useDrizzle()
      .update(detectionTable)
      .set({
        alternatives: [
          { speciesId: idOf('Pie bavarde'), score: 0.6 },
          { speciesId: idOf('Geai des chênes'), score: 0.25 },
          { speciesId: idOf('Corneille noire'), score: 0.1 },
        ],
      })
      .where(eq(detectionTable.id, 'b'))
      .run();
    ingestDetection(detection('b', 12, 20));

    const [visit] = await visits();
    const suggestions = await suggestSpecies(visit!.id, 4, 'fr');
    expect(suggestions?.slice(0, 2)).toEqual([
      { id: idOf('Geai des chênes'), name: 'Geai des chênes', score: 0.25 },
      { id: idOf('Corneille noire'), name: 'Corneille noire', score: 0.1 },
    ]);
  });
});
