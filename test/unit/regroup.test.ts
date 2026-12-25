import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { favoriteTable, settingTable, siteTable, speciesTable } from '../../server/database/schema';
import { useDrizzle } from '../../server/utils/drizzle';
import { ingestDetection } from '../../server/utils/ingest';
import { applyRegrouping, previewRegrouping } from '../../server/utils/regroup';
import { resetSettingsCache, saveSettings } from '../../server/utils/settings';
import { seedSpecies } from '../../server/utils/species';
import { setFavorite } from '../../server/utils/favorites';
import { mergeVisits } from '../../server/utils/visit-actions';
import { updateVisitGaps, visitGapOf, visitGaps } from '../../server/utils/visit-gap';
import { addAccount, at, detection, emptyDatabase, identifyAs, visits } from '../helpers';

const speciesId = (frenchName: string) =>
  useDrizzle().select().from(speciesTable).where(eq(speciesTable.frenchName, frenchName)).get()!.id;
const site = () => useDrizzle().select().from(siteTable).get()!;
const setSiteGap = (seconds: number | null) => useDrizzle().update(siteTable).set({ visitGapSeconds: seconds }).run();
const detectionsOf = async () => (await visits()).map(visit => visit.detections.join(''));

/** A day of visits: a few birds a few seconds apart, then nothing for a quarter of an hour or more. */
const ingestDay = (visitsCount: number) => {
  let time = 0;
  for (let visit = 0; visit < visitsCount; visit++) {
    for (let bird = 0; bird < 4; bird++) {
      ingestDetection(detection(`v${visit}b${bird}`, time, time + 8));
      time += 8 + 3 + ((visit + bird) % 5) * 4;
    }
    time += 900 + (visit % 7) * 300;
  }
  return time;
};

beforeEach(() => {
  useDrizzle().delete(settingTable).run();
  resetSettingsCache();
  emptyDatabase();
  seedSpecies();
});

describe('automatic gap', () => {
  it('is computed for each site from its detections, and followed in automatic mode', () => {
    const end = ingestDay(20);
    expect(site().visitGapSeconds).toBeNull();

    const [computed] = updateVisitGaps(at(end));
    // Pauses of 3 to 19 s within visits, of 15 min or more between them.
    expect(computed!.visitGapSeconds).toBeGreaterThan(19);
    expect(computed!.visitGapSeconds).toBeLessThan(900);
    expect(site()).toMatchObject({ visitGapSeconds: computed!.visitGapSeconds, visitGapComputedAt: at(end) });
    expect(visitGapOf(site())).toBe(computed!.visitGapSeconds! * 1000);
    expect(visitGaps()).toMatchObject([
      { name: 'Mangeoire', automaticSeconds: computed!.visitGapSeconds, usedSeconds: computed!.visitGapSeconds },
    ]);
  });

  it('is left empty with too few detections: the gap set by hand applies', () => {
    ingestDay(2);
    updateVisitGaps(at(4000));

    expect(site().visitGapSeconds).toBeNull();
    expect(visitGapOf(site())).toBe(60_000);
  });

  it('gives way to the gap set by hand in manual mode', () => {
    ingestDetection(detection('a', 0, 10));
    setSiteGap(30);
    expect(visitGapOf(site())).toBe(30_000);

    saveSettings({ visitGapMode: 'manual', visitGapSeconds: 90 });
    expect(visitGapOf(site())).toBe(90_000);
  });

  it('groups the detections that arrive', async () => {
    ingestDetection(detection('a', 0, 10));
    setSiteGap(30);
    // 40 s without a bird: beyond the site's gap, within the default one.
    ingestDetection(detection('b', 50, 60));
    expect(await detectionsOf()).toEqual(['a', 'b']);

    saveSettings({ visitGapMode: 'manual' });
    ingestDetection(detection('c', 70, 80));
    expect(await detectionsOf()).toEqual(['abc']);
  });
});

describe('same species', () => {
  it('a bird of the species that left last may come back later', async () => {
    const greatTit = speciesId('Mésange charbonnière');
    ingestDetection(detection('a', 0, 10));
    ingestDetection(detection('b', 100, 110));
    expect(await detectionsOf()).toEqual(['a', 'b']);

    identifyAs('a', greatTit, 0.9);
    identifyAs('b', greatTit, 0.9);
    expect(await detectionsOf()).toEqual(['ab']);

    identifyAs('b', speciesId('Rougegorge familier'), 0.9);
    expect(await detectionsOf()).toEqual(['a', 'b']);
  });
});

describe('regrouping the history', () => {
  beforeEach(() => {
    // With a gap of 60 s: two visits.
    for (const [id, from] of [
      ['a', 0],
      ['b', 40],
      ['c', 90],
      ['d', 300],
      ['e', 330],
    ] as const)
      ingestDetection(detection(id, from, from + 10));
  });

  it('compares the saved rules with the visits as they are, without changing them', async () => {
    expect(previewRegrouping()).toMatchObject([
      { name: 'Mangeoire', gapSeconds: 60, visits: 2, regrouped: 2, unchanged: 2, locked: 0, changes: [] },
    ]);

    saveSettings({ visitGapMode: 'manual', visitGapSeconds: 35 });
    const [preview] = previewRegrouping();
    const [first, second] = await visits();
    expect(preview).toMatchObject({ gapSeconds: 35, visits: 2, regrouped: 3, unchanged: 1 });
    expect(preview!.changes).toEqual([{ startedAt: at(0), endedAt: at(100), before: [first!.id], after: 2 }]);
    // Nothing moved yet.
    expect(await detectionsOf()).toEqual(['abc', 'de']);
    expect(second!.id).toBeGreaterThan(first!.id);
  });

  it('applies them, keeping the identifiers and the favorites', async () => {
    const [first] = await visits();
    addAccount('robin');
    setFavorite('robin', first!.id, true);

    saveSettings({ visitGapMode: 'manual', visitGapSeconds: 35 });
    applyRegrouping();

    const after = await visits();
    expect(after.map(visit => visit.detections.join(''))).toEqual(['ab', 'c', 'de']);
    expect(after[0]!.id).toBe(first!.id);
    // Both halves of the favorite are.
    const favorites = useDrizzle().select().from(favoriteTable).all();
    expect(favorites.map(favorite => favorite.visitId).sort((a, b) => a - b)).toEqual([after[0]!.id, after[1]!.id]);
    expect(previewRegrouping()[0]!.changes).toEqual([]);

    // And back: the split visits join again.
    saveSettings({ visitGapSeconds: 60 });
    applyRegrouping();
    expect(await detectionsOf()).toEqual(['abc', 'de']);
  });

  it('never touches a visit locked by hand', async () => {
    const [first, second] = await visits();
    mergeVisits(first!.id, second!.id);

    saveSettings({ visitGapMode: 'manual', visitGapSeconds: 20 });
    expect(previewRegrouping()).toMatchObject([{ visits: 0, regrouped: 0, locked: 1, changes: [] }]);
    applyRegrouping();
    expect(await detectionsOf()).toEqual(['abcde']);
  });
});
