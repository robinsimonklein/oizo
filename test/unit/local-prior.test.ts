import { describe, expect, it } from 'vitest';
import { fisherAlpha, learnFromVisits, type PastVisit } from '../../shared/utils/local-prior';

const TIT = 1;
const NUTHATCH = 2;
const ROBIN = 3;
const NEWCOMER = 9;

const seen = (...species: number[]): PastVisit => ({ seen: species, judged: [] });
const times = (count: number, visit: PastVisit) => Array.from({ length: count }, () => visit);
const hesitation = [
  { speciesId: NEWCOMER, score: 0.45 },
  { speciesId: TIT, score: 0.35 },
];

describe('diversity of a site', () => {
  it('solves S = α ln(1 + N / α)', () => {
    for (const [species, sightings] of [
      [1, 2],
      [1, 5000],
      [15, 400],
      [99, 100],
    ] as const) {
      const alpha = fisherAlpha(species, sightings);
      expect(alpha).toBeGreaterThan(0);
      expect(alpha * Math.log1p(sightings / alpha)).toBeCloseTo(species, 6);
    }
  });

  it('says nothing while every sighting is of another species', () => {
    expect(fisherAlpha(0, 0)).toBe(Infinity);
    expect(fisherAlpha(3, 3)).toBe(Infinity);
  });
});

describe('history of a site', () => {
  it('leaves the model alone without any history', () => {
    const history = learnFromVisits([]);
    expect(history.rank(hesitation)).toEqual(hesitation);
    expect(history.trust).toBeCloseTo(0.5);
  });

  it('prefers a species that keeps coming to one never seen, and keeps the scores of the model', () => {
    const history = learnFromVisits([...times(10, seen(TIT)), seen(NUTHATCH), seen(ROBIN)]);
    expect(history.rank(hesitation)).toEqual([hesitation[1], hesitation[0]]);
  });

  it('still lets a new species through when the image clearly favors it', () => {
    const history = learnFromVisits([...times(10, seen(TIT)), seen(NUTHATCH), seen(ROBIN)]);
    const [best] = history.rank([
      { speciesId: NEWCOMER, score: 0.6 },
      { speciesId: TIT, score: 0.05 },
    ]);
    expect(best!.speciesId).toBe(NEWCOMER);
  });

  it('trusts the history more when it would have been right, less when it would have been wrong', () => {
    const start = [...times(10, seen(TIT)), seen(NUTHATCH), seen(ROBIN)];
    const judgedAs = (speciesId: number) =>
      learnFromVisits([...start, ...times(8, { seen: [], judged: [{ speciesId, candidates: hesitation }] })]);

    const helpful = judgedAs(TIT);
    expect(helpful.trust).toBeGreaterThan(0.5);
    expect(helpful).toMatchObject({ judged: 8, model: 0, local: 8 });

    const misleading = judgedAs(NEWCOMER);
    expect(misleading.trust).toBeLessThan(0.5);
    expect(misleading.model).toBe(8);
  });

  it('judges a bird only with what was known before its visit', () => {
    const visit = { seen: [TIT], judged: [{ speciesId: TIT, candidates: hesitation }] };
    expect(learnFromVisits([visit])).toMatchObject({ judged: 1, model: 0, local: 0 });
  });

  it('counts the birds of one species in one visit as one', () => {
    const start = [...times(10, seen(TIT)), seen(NUTHATCH)];
    const bird = { speciesId: TIT, candidates: hesitation };
    const one = learnFromVisits([...start, { seen: [], judged: [bird] }]);
    const five = learnFromVisits([...start, { seen: [], judged: [bird, bird, bird, bird, bird] }]);
    expect(five.trust).toBeCloseTo(one.trust);
  });
});
