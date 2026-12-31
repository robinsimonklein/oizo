import { eq } from 'drizzle-orm';
import { beforeEach, expect, it } from 'vitest';
import { findStandouts } from '../../server/utils/standouts';
import { useDrizzle } from '../../server/utils/drizzle';
import { siteSpeciesTable, siteTable, speciesTable, visitSpeciesTable, visitTable } from '../../server/database/schema';
import { seedSpecies } from '../../server/utils/species';
import { emptyDatabase } from '../helpers';

const day = (number: number) => new Date(Date.UTC(2026, 0, number, 12));
let species: number[];
let sites: number[];

const seen = (at: Date, index: number, site = 0) => {
  const db = useDrizzle();
  const { id } = db.insert(visitTable).values({ siteId: sites[site]!, startedAt: at, endedAt: at }).returning().get();
  db.insert(visitSpeciesTable)
    .values({ visitId: id, speciesId: species[index]!, birds: 1, detections: 1, reviewed: false })
    .run();
  return id;
};

beforeEach(() => {
  emptyDatabase();
  seedSpecies();
  const db = useDrizzle();
  species = db
    .select()
    .from(speciesTable)
    .limit(3)
    .all()
    .map(({ id }) => id);
  db.delete(siteTable).run();
  sites = ['Garden', 'Nest box'].map(
    name =>
      db
        .insert(siteTable)
        .values({ name, type: 'feeder', createdAt: day(1) })
        .returning()
        .get().id,
  );
});

it('finds the species new, or back after a long absence', () => {
  seen(day(1), 0);
  seen(day(1), 1);
  seen(day(80), 1);
  const back = seen(day(100), 0);
  seen(day(100), 1);
  const fresh = seen(day(101), 2);
  // Already there the day before.
  seen(day(102), 2);
  expect(findStandouts(day(100))).toEqual([
    { visitId: back, speciesId: species[0], kind: 'back', previousAt: day(1).toISOString() },
    { visitId: fresh, speciesId: species[2], kind: 'new', previousAt: null },
  ]);
});

it('tells no species as new while the feeder settles', () => {
  seen(day(1), 0);
  seen(day(4), 1);
  const settled = seen(day(9), 2);
  expect(findStandouts(day(1)).map(({ visitId }) => visitId)).toEqual([settled]);
  expect(findStandouts(day(20))).toEqual([]);
});

it('judges each visit on its own site', () => {
  seen(day(1), 0);
  seen(day(1), 1, 1);
  const visit = seen(day(20), 0, 1);
  const expected = [{ visitId: visit, speciesId: species[0], kind: 'new', previousAt: null }];
  expect(findStandouts(day(20))).toEqual(expected);
  expect(findStandouts(day(20), sites[1])).toEqual(expected);
  expect(findStandouts(day(20), sites[0])).toEqual([]);
});

it('finds the species rare in the sector at that date', () => {
  const db = useDrizzle();
  const months = (count: number) => Array.from({ length: 12 }, () => count);
  db.update(siteTable)
    .set({ monthTotals: months(10_000) })
    .where(eq(siteTable.id, sites[0]!))
    .run();
  db.insert(siteSpeciesTable)
    .values(
      [500, 1].map((count, index) => ({
        siteId: sites[0]!,
        speciesId: species[index]!,
        occurrences: count * 12,
        months: months(count),
      })),
    )
    .run();
  for (const index of [0, 1]) seen(day(1), index);
  for (const index of [0, 1]) seen(day(15), index);
  seen(day(16), 0);
  const rare = seen(day(16), 1);
  expect(findStandouts(day(16))).toEqual([
    { visitId: rare, speciesId: species[1], kind: 'rare', previousAt: day(15).toISOString() },
  ]);
});
