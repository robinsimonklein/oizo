import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { detectionTable, settingTable, visitTable } from '../../server/database/schema';
import { useDrizzle } from '../../server/utils/drizzle';
import { ingestDetection } from '../../server/utils/ingest';
import { resetSettingsCache } from '../../server/utils/settings';
import { findVisits, neighbours } from '../../server/utils/visit';
import { dismissVisit, mergeVisits, setFavorite, splitVisit } from '../../server/utils/visit-actions';
import { detection, emptyDatabase, visits } from '../helpers';

const ids = async () => (await visits()).map(visit => visit.id);
const visitRow = (id: number) => useDrizzle().select().from(visitTable).where(eq(visitTable.id, id)).get();

beforeEach(() => {
  useDrizzle().delete(settingTable).run();
  resetSettingsCache();
  emptyDatabase();
  // Two visits more than a minute apart.
  ingestDetection(detection('a', 0, 10));
  ingestDetection(detection('b', 20, 30));
  ingestDetection(detection('c', 200, 210));
});

describe('favoris', () => {
  it('se posent, se filtrent et s’enlèvent', async () => {
    const [first] = await ids();
    expect(setFavorite(first!, true)).toBe(true);

    expect((await findVisits({ favorite: true })).map(visit => visit.id)).toEqual([first]);
    expect((await findVisits({ favorite: true }))[0]!.favorite).toBe(true);

    setFavorite(first!, false);
    expect(await findVisits({ favorite: true })).toEqual([]);
    expect(setFavorite(9999, true)).toBe(false);
  });

  it('survivent au regroupement de la visite', async () => {
    const [first] = await ids();
    setFavorite(first!, true);
    // A late detection links the two visits.
    ingestDetection(detection('d', 25, 195));

    expect(await visits()).toHaveLength(1);
    expect((await findVisits({ favorite: true })).map(visit => visit.id)).toEqual([first]);
  });
});

describe('pas un oiseau', () => {
  it('fait disparaître la visite sans que Frigate la recrée', async () => {
    const [first, second] = await ids();
    expect(dismissVisit(first!)).toBe(true);

    expect(await ids()).toEqual([second]);
    // A new Frigate message for the same detection does not bring it back.
    ingestDetection(detection('a', 0, 12));
    expect(await ids()).toEqual([second]);
    expect(
      useDrizzle().select().from(detectionTable).where(eq(detectionTable.id, 'a')).get()!.dismissedAt,
    ).not.toBeNull();
  });
});

describe('fusion et découpage', () => {
  it('fusionne deux visites voisines et ne les sépare plus', async () => {
    const [first, second] = await ids();
    expect(await neighbours(visitRow(first!)!)).toEqual({ previousId: null, nextId: second });

    expect(mergeVisits(first!, second!)).toBe(true);
    expect(await visits()).toMatchObject([
      { id: first, detections: ['a', 'b', 'c'], endedAt: detection('c', 200, 210).endedAt },
    ]);

    // A new message does not split the locked visit again.
    ingestDetection(detection('c', 200, 215));
    expect(await visits()).toMatchObject([{ id: first, detections: ['a', 'b', 'c'] }]);
    expect((await findVisits())[0]!.locked).toBe(true);
  });

  it('coupe une visite avant une détection', async () => {
    const [first] = await ids();
    const created = splitVisit(first!, 'b');

    expect(created).toBeTypeOf('number');
    expect((await visits()).map(visit => visit.detections)).toEqual([['a'], ['b'], ['c']]);
    // The two pieces stay separate despite the minute's gap.
    ingestDetection(detection('b', 20, 31));
    expect((await visits()).map(visit => visit.detections)).toEqual([['a'], ['b'], ['c']]);
  });

  it('refuse une coupe vide ou une fusion entre sites', async () => {
    const [first, second] = await ids();
    expect(splitVisit(first!, 'a')).toBeUndefined();
    expect(splitVisit(first!, 'c')).toBeUndefined();

    ingestDetection(detection('n', 0, 10, { frigateId: 'n', camera: 'nichoir' }));
    const other = (await visits()).find(visit => visit.detections.includes('n'))!.id;
    expect(mergeVisits(first!, other)).toBe(false);
    expect(mergeVisits(first!, first!)).toBe(false);
    expect(second).toBeDefined();
  });
});
