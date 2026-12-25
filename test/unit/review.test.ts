import { and, eq, isNull } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { detectionTable, speciesTable, userTable, visitTable } from '../../server/database/schema';
import { useDrizzle } from '../../server/utils/drizzle';
import { ingestDetection } from '../../server/utils/ingest';
import { referenceOf, reviewDetection, reviewVisit, suggestSpecies, unconfirmSpecies } from '../../server/utils/review';
import { listSeenSpecies } from '../../server/utils/seen-species';
import { findVisits, toVisit, toVisitDetections } from '../../server/utils/visit';
import { seedSpecies } from '../../server/utils/species';
import { at, detection, emptyDatabase, identifyAs, visits } from '../helpers';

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

const magpie = () => idOf('Pie bavarde');

describe('reviewing the birds of a species in a visit', () => {
  it('replaces their species, sets it on each of them and writes it in Frigate', async () => {
    const [visit] = await visits();

    expect(await reviewVisit(visit!.id, magpie(), idOf('Geai des chênes'))).toEqual({ visitId: visit!.id });

    expect(await visits()).toMatchObject([{ id: visit!.id, species: ['Geai des chênes'] }]);
    // The model's score was for another species.
    expect(stored('a')).toMatchObject({ speciesId: idOf('Geai des chênes'), speciesScore: null });
    expect(stored('a').reviewedAt).not.toBeNull();
    // Frigate's sub-label is in a stable language, whoever reviews.
    expect(subLabels).toEqual([{ subLabel: 'Eurasian jay', subLabelScore: 1 }]);
  });

  it('withstands the identifications that follow', async () => {
    const [visit] = await visits();
    await reviewVisit(visit!.id, magpie(), idOf('Geai des chênes'));

    identify('a', 'Pie bavarde', 0.9);
    ingestDetection(detection('a', 0, 10));

    expect(await visits()).toMatchObject([{ id: visit!.id, species: ['Geai des chênes'] }]);
  });

  it('leaves the other species of the visit alone', async () => {
    ingestDetection(detection('b', 5, 12));
    identify('b', 'Geai des chênes', 0.5);
    ingestDetection(detection('b', 5, 12));
    const [visit] = await visits();
    expect(visit).toMatchObject({ species: ['Pie bavarde', 'Geai des chênes'], detections: ['a', 'b'] });

    await reviewVisit(visit!.id, magpie(), magpie());

    expect(stored('b')).toMatchObject({ speciesId: idOf('Geai des chênes'), reviewedAt: null });
    expect(subLabels).toEqual([{ subLabel: 'Eurasian magpie', subLabelScore: 1 }]);
    expect(await visits()).toMatchObject([{ id: visit!.id, detections: ['a', 'b'] }]);
  });

  it('names the birds left without species', async () => {
    ingestDetection(detection('b', 5, 12));
    useDrizzle().update(detectionTable).set({ identifiedAt: new Date() }).where(eq(detectionTable.id, 'b')).run();
    const [visit] = await visits();

    expect(await reviewVisit(visit!.id, null, idOf('Geai des chênes'))).toEqual({ visitId: visit!.id });

    expect(stored('a').reviewedAt).toBeNull();
    expect(await visits()).toMatchObject([{ species: ['Pie bavarde', 'Geai des chênes'] }]);
  });

  it('counts the confirmed species as sure in the notebook', async () => {
    expect(listSeenSpecies(undefined, undefined, 'fr')).toMatchObject([{ sure: false }]);

    const [visit] = await visits();
    await reviewVisit(visit!.id, magpie(), magpie());

    expect(listSeenSpecies(undefined, undefined, 'fr')).toMatchObject([
      { name: 'Pie bavarde', sure: true, coverId: 'a' },
    ]);
    expect(listSeenSpecies(undefined, undefined, 'en')).toMatchObject([{ name: 'Eurasian magpie' }]);
    // A confirmation keeps the model's score.
    expect(stored('a').speciesScore).toBe(0.55);
  });

  it('changes the birds already set by hand too, when all of a settled species are asked for', async () => {
    const [visit] = await visits();
    await reviewVisit(visit!.id, magpie(), magpie());
    // Set by hand, they keep their species from a review…
    expect(await reviewVisit(visit!.id, magpie(), idOf('Geai des chênes'))).toBe(false);
    // … but not from a change of the whole species.
    expect(await reviewVisit(visit!.id, magpie(), idOf('Geai des chênes'), { all: true })).toEqual({
      visitId: visit!.id,
    });
    expect(stored('a')).toMatchObject({ speciesId: idOf('Geai des chênes'), speciesScore: null });
  });

  it('refuses an unknown visit or species, or birds that are not there', async () => {
    const [visit] = await visits();
    expect(await reviewVisit(999, magpie(), magpie())).toBe(false);
    expect(await reviewVisit(visit!.id, magpie(), 999_999)).toBe(false);
    expect(await reviewVisit(visit!.id, idOf('Geai des chênes'), magpie())).toBe(false);
  });
});

describe('confirming a species the model is sure of', () => {
  const addUser = (id: string) =>
    useDrizzle()
      .insert(userTable)
      .values({ id, name: id, email: `${id}@oizo.test`, emailVerified: false, createdAt: at(0), updatedAt: at(0) })
      .run();
  const summary = async (visitId: number) => {
    const visit = await useDrizzle().query.visitTable.findFirst({
      where: { id: visitId },
      with: {
        site: true,
        species: { with: { species: true } },
        detections: { with: { species: true, reviewer: true } },
      },
    });
    return { ...toVisit(visit!), detections: toVisitDetections(visit!.detections) };
  };

  beforeEach(() => {
    identify('a', 'Pie bavarde', 0.95);
    ingestDetection(detection('a', 0, 10));
    addUser('robin');
  });

  it('keeps who confirmed it and when, without asking anything before', async () => {
    const [visit] = await visits();
    expect((await summary(visit!.id)).species).toMatchObject([{ sure: true, reviewed: false, toReview: false }]);

    expect(await reviewVisit(visit!.id, magpie(), magpie(), { userId: 'robin' })).toEqual({ visitId: visit!.id });

    expect(stored('a')).toMatchObject({ speciesScore: 0.95, reviewedBy: 'robin', reviewedAt: at(15) });
    const after = await summary(visit!.id);
    expect(after.species).toMatchObject([{ sure: true, reviewed: true }]);
    expect(after.detections).toMatchObject([{ reviewedBy: 'robin', reviewedAt: at(15).toISOString() }]);
  });

  it('takes a confirmation back to the model’s word', async () => {
    const [visit] = await visits();
    await reviewVisit(visit!.id, magpie(), magpie(), { userId: 'robin' });
    subLabels.length = 0;

    expect(await unconfirmSpecies(visit!.id, magpie())).toBe(true);

    expect(stored('a')).toMatchObject({ speciesId: magpie(), speciesScore: 0.95, reviewedAt: null, reviewedBy: null });
    expect((await summary(visit!.id)).species).toMatchObject([{ reviewed: false, sure: true }]);
    // Frigate shows the model's confidence again.
    expect(subLabels).toEqual([{ subLabel: 'Eurasian magpie', subLabelScore: 0.95 }]);
    // Nothing left to take back.
    expect(await unconfirmSpecies(visit!.id, magpie())).toBe(false);
  });

  it('does not undo a correction', async () => {
    const [visit] = await visits();
    await reviewVisit(visit!.id, magpie(), idOf('Geai des chênes'), { userId: 'robin' });

    expect(await unconfirmSpecies(visit!.id, idOf('Geai des chênes'))).toBe(false);
    expect(stored('a')).toMatchObject({ speciesId: idOf('Geai des chênes'), reviewedBy: 'robin' });
  });

  it('forgets who confirmed once the account is deleted, not the confirmation', async () => {
    const [visit] = await visits();
    await reviewVisit(visit!.id, magpie(), magpie(), { userId: 'robin' });

    useDrizzle().delete(userTable).where(eq(userTable.id, 'robin')).run();

    expect(stored('a')).toMatchObject({ reviewedBy: null, reviewedAt: at(15) });
  });
});

describe('reviewing one bird', () => {
  it('sets its species in its visit, and writes it in Frigate', async () => {
    ingestDetection(detection('b', 5, 12));
    ingestDetection(detection('b', 5, 12));
    const [visit] = await visits();
    expect(visit).toMatchObject({ detections: ['a', 'b'] });

    const moved = await reviewDetection('b', idOf('Geai des chênes'));

    expect(await visits()).toMatchObject([
      { id: visit!.id, species: ['Pie bavarde', 'Geai des chênes'], detections: ['a', 'b'] },
    ]);
    expect(moved).toEqual({ visitId: visit!.id });
    expect(stored('b')).toMatchObject({ speciesId: idOf('Geai des chênes'), speciesScore: null });
    expect(subLabels).toEqual([{ subLabel: 'Eurasian jay', subLabelScore: 1 }]);
  });

  it('leaves the other birds taken for the same species to review', async () => {
    ingestDetection(detection('b', 5, 12));
    identify('b', 'Pie bavarde', 0.5);
    ingestDetection(detection('b', 5, 12));
    const toReview = async () => (await findVisits({}, 'fr'))[0]!.species.map(group => [group.name, group.toReview]);

    // One of the two was a jay: the other is still to review.
    await reviewDetection('b', idOf('Geai des chênes'));
    expect(Object.fromEntries(await toReview())).toEqual({ 'Pie bavarde': true, 'Geai des chênes': false });
    expect(stored('a').reviewedAt).toBeNull();
  });

  it('does not vouch for the other birds of the species it confirms', async () => {
    ingestDetection(detection('b', 5, 12));
    identify('b', 'Pie bavarde', 0.5);
    ingestDetection(detection('b', 5, 12));
    const magpies = async () => (await findVisits({}, 'fr'))[0]!.species[0];

    await reviewDetection('a', magpie());
    expect(await magpies()).toMatchObject({ toReview: true, reviewed: false });
    await reviewDetection('b', magpie());
    expect(await magpies()).toMatchObject({ toReview: false, reviewed: true });
  });

  it('refuses an unknown detection or species', async () => {
    expect(await reviewDetection('z', magpie())).toBeUndefined();
    expect(await reviewDetection('a', 999_999)).toBeUndefined();
  });
});

describe('a correction that makes a bird the species that left last', () => {
  // 70 s without a bird: past the gap (60 s), within twice the gap for a bird of the species that left last.
  beforeEach(() => {
    ingestDetection(detection('b', 80, 85));
    identifyAs('b', idOf('Geai des chênes'), 0.8);
    vi.setSystemTime(at(200));
  });
  const detectionsOf = async () => (await visits()).map(visit => visit.detections.join(''));

  it('joins the visit of that species, for one bird', async () => {
    const [first, second] = await visits();
    expect(await detectionsOf()).toEqual(['a', 'b']);

    const moved = await reviewDetection('b', magpie());

    expect(await detectionsOf()).toEqual(['ab']);
    const [joined] = await visits();
    expect([first!.id, second!.id]).toContain(joined!.id);
    expect(moved).toEqual({ visitId: joined!.id });
    expect(joined).toMatchObject({ species: ['Pie bavarde'] });
  });

  it('joins the visit of that species, for a species of a visit', async () => {
    const [, second] = await visits();

    const done = await reviewVisit(second!.id, idOf('Geai des chênes'), magpie());

    expect(await detectionsOf()).toEqual(['ab']);
    expect(done).toEqual({ visitId: (await visits())[0]!.id });
  });

  it('leaves alone a visit split or merged by hand', async () => {
    const [, second] = await visits();
    useDrizzle()
      .update(visitTable)
      .set({ lockedAt: at(150) })
      .where(eq(visitTable.id, second!.id))
      .run();

    expect(await reviewDetection('b', magpie())).toEqual({ visitId: second!.id });
    expect(await detectionsOf()).toEqual(['a', 'b']);
    expect((await visits())[1]).toMatchObject({ species: ['Pie bavarde'] });
  });
});

describe('the “to review” queue', () => {
  it('offers the visits with a hesitant species, until it is confirmed', async () => {
    const queue = async () => (await findVisits({ toReview: true }, 'fr')).map(visit => visit.species);
    expect(await queue()).toMatchObject([[{ name: 'Pie bavarde', toReview: true }]]);

    const [visit] = await visits();
    await reviewVisit(visit!.id, magpie(), magpie());
    expect(await queue()).toEqual([]);
  });

  it('leaves out sure species, and birds still being identified', async () => {
    ingestDetection(detection('b', 300, 310));
    identify('b', 'Geai des chênes', 0.9);
    ingestDetection(detection('b', 300, 310));
    ingestDetection(detection('c', 600, 610));

    const toReview = await findVisits({ toReview: true }, 'fr');
    expect(toReview.map(visit => visit.species.map(item => item.name))).toEqual([['Pie bavarde']]);
    expect(await findVisits(undefined, 'fr')).toHaveLength(3);

    // A limit counts the visits to review, not those the query read before sorting them out.
    const latest = await findVisits({ limit: 2 }, 'fr');
    expect(latest.map(visit => visit.id)).toEqual(
      (await findVisits(undefined, 'fr')).slice(0, 2).map(visit => visit.id),
    );
    expect((await findVisits({ toReview: true, limit: 1 }, 'fr')).map(visit => visit.species[0]!.name)).toEqual([
      'Pie bavarde',
    ]);

    // The older ones of a list: those that began before a moment, the most recent first.
    const all = await findVisits(undefined, 'fr');
    const older = await findVisits({ before: new Date(all[0]!.startedAt) }, 'fr');
    expect(older.map(visit => visit.id)).toEqual(all.slice(1).map(visit => visit.id));
    expect(await findVisits({ before: new Date(all.at(-1)!.startedAt) }, 'fr')).toEqual([]);
  });

  it('adds the birds left without species once identification is over', async () => {
    ingestDetection(detection('c', 600, 610));
    useDrizzle().update(detectionTable).set({ identifiedAt: new Date() }).where(eq(detectionTable.id, 'c')).run();
    ingestDetection(detection('c', 600, 610));

    const toReview = await findVisits({ toReview: true }, 'fr');
    expect(toReview.map(visit => visit.species.map(item => item.name))).toEqual([[null], ['Pie bavarde']]);
  });
});

describe('species suggested to correct', () => {
  it('takes the regulars of the site, without the current one', async () => {
    ingestDetection(detection('b', 12, 20));
    identify('b', 'Geai des chênes', 0.3);
    ingestDetection(detection('b', 12, 20));
    ingestDetection(detection('c', 300, 310));
    identify('c', 'Mésange charbonnière', 0.9);
    ingestDetection(detection('c', 300, 310));

    const [visit] = await visits();
    // The magpie's bird had no other guess: the regulars of the site.
    expect((await suggestSpecies(visit!.id, magpie(), 4, 'fr'))?.map(item => item.name).sort()).toEqual([
      'Geai des chênes',
      'Mésange charbonnière',
    ]);
    expect(await suggestSpecies(999, null)).toBeUndefined();
  });

  it('only looks at the birds of the species reviewed', async () => {
    ingestDetection(detection('b', 12, 20));
    identify('b', 'Geai des chênes', 0.3);
    ingestDetection(detection('b', 12, 20));

    const [visit] = await visits();
    expect((await suggestSpecies(visit!.id, idOf('Geai des chênes'), 4, 'fr'))?.map(item => item.name)).toEqual([
      'Pie bavarde',
    ]);
  });

  it('ranks the model’s other guesses first, with their best score', async () => {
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
    const suggestions = await suggestSpecies(visit!.id, magpie(), 4, 'fr');
    expect(suggestions?.slice(0, 2)).toEqual([
      { id: idOf('Geai des chênes'), name: 'Geai des chênes', score: 0.25 },
      { id: idOf('Corneille noire'), name: 'Corneille noire', score: 0.1 },
    ]);
  });
});

describe('a picture of a species to compare with', () => {
  const withSnapshot = (id: string) =>
    useDrizzle().update(detectionTable).set({ hasSnapshot: true }).where(eq(detectionTable.id, id)).run();

  it('is a bird of the species that is certain, outside the visit reviewed', async () => {
    withSnapshot('a');
    const [visit] = await visits();
    // The only magpie is the hesitant one being reviewed.
    expect(referenceOf(magpie(), visit!.id)).toBeNull();

    ingestDetection(detection('c', 300, 310));
    identify('c', 'Pie bavarde', 0.5);
    withSnapshot('c');
    ingestDetection(detection('d', 600, 610));
    identify('d', 'Pie bavarde', 0.9);
    withSnapshot('d');
    // Another hesitant one does not count, the one the model was sure of does.
    expect(referenceOf(magpie(), visit!.id)).toBe('d');

    await reviewDetection('c', magpie());
    // Set by hand comes first.
    expect(referenceOf(magpie(), visit!.id)).toBe('c');
  });
});
