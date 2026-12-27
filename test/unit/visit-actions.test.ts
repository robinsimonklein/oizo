import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { detectionTable, favoriteTable, settingTable, userTable, visitTable } from '../../server/database/schema';
import { useDrizzle } from '../../server/utils/drizzle';
import { ingestDetection } from '../../server/utils/ingest';
import { resetSettingsCache } from '../../server/utils/settings';
import { findVisits, neighbours } from '../../server/utils/visit';
import { dismissVisit, mergeVisits, splitVisit } from '../../server/utils/visit-actions';
import { setFavorite } from '../../server/utils/favorites';
import { addAccount, detection, emptyDatabase, visits } from '../helpers';

const ids = async () => (await visits()).map(visit => visit.id);
const visitRow = (id: number) => useDrizzle().select().from(visitTable).where(eq(visitTable.id, id)).get();

beforeEach(() => {
  useDrizzle().delete(settingTable).run();
  resetSettingsCache();
  emptyDatabase();
  addAccount('robin');
  addAccount('lea');
  // Two visits more than a minute apart.
  ingestDetection(detection('a', 0, 10));
  ingestDetection(detection('b', 20, 30));
  ingestDetection(detection('c', 200, 210));
});

const favoritesOf = async (userId: string) =>
  (await findVisits({ userId, favorite: true })).map(visit => visit.id).sort((a, b) => a - b);

describe('favorites', () => {
  it('are set, listed and removed, each account its own', async () => {
    const [first, second] = await ids();
    expect(setFavorite('robin', first!, true)).toBe(true);
    expect(setFavorite('robin', first!, true)).toBe(true);
    setFavorite('lea', second!, true);

    expect(await favoritesOf('robin')).toEqual([first]);
    expect(await favoritesOf('lea')).toEqual([second]);
    const seen = async (userId?: string) =>
      (await findVisits({ userId })).filter(visit => visit.favorite).map(visit => visit.id);
    expect(await seen('robin')).toEqual([first]);
    // Without an account (a shared link), nobody's favorites show.
    expect(await seen()).toEqual([]);

    setFavorite('robin', first!, false);
    expect(await favoritesOf('robin')).toEqual([]);
    expect(await favoritesOf('lea')).toEqual([second]);
    expect(setFavorite('robin', 9999, true)).toBe(false);
  });

  it('survive the regrouping of the visit, for each account', async () => {
    const [first, second] = await ids();
    setFavorite('robin', first!, true);
    setFavorite('lea', first!, true);
    setFavorite('lea', second!, true);
    // A late detection links the two visits.
    ingestDetection(detection('d', 25, 195));

    expect(await visits()).toHaveLength(1);
    expect(await favoritesOf('robin')).toEqual(await ids());
    expect(await favoritesOf('lea')).toEqual(await ids());
  });

  it('follow a visit merged, then split', async () => {
    const [first, second] = await ids();
    setFavorite('robin', first!, true);
    setFavorite('robin', second!, true);
    setFavorite('lea', second!, true);

    mergeVisits(first!, second!);
    expect(await favoritesOf('robin')).toEqual([first]);
    expect(await favoritesOf('lea')).toEqual([first]);

    const created = splitVisit(first!, 'c');
    expect(await favoritesOf('robin')).toEqual([first, created]);
    expect(await favoritesOf('lea')).toEqual([first, created]);
  });

  it('go with their account', async () => {
    const [first] = await ids();
    setFavorite('robin', first!, true);
    setFavorite('lea', first!, true);
    useDrizzle().delete(userTable).where(eq(userTable.id, 'robin')).run();

    expect(useDrizzle().select().from(favoriteTable).all()).toMatchObject([{ userId: 'lea', visitId: first }]);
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
    expect(await neighbours(visitRow(first!)!)).toMatchObject({
      older: null,
      newer: { id: second, startedAt: detection('c', 200, 210).startedAt.toISOString() },
    });
    expect(await neighbours(visitRow(second!)!)).toMatchObject({ older: { id: first }, newer: null });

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
