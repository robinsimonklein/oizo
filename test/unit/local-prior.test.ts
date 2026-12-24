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

describe('sound heard during the visits, on trial', () => {
  const MARSH = 4;
  const WILLOW = 5;
  // The image hesitates between two tits; the marsh tit's call is heard.
  const call = (marsh: number, willow: number) => [
    { speciesId: WILLOW, score: 0.5, sound: willow },
    { speciesId: MARSH, score: 0.4, sound: marsh },
  ];

  it('weighs as much as the image allows while no reviewed bird says anything (a provisional weight)', () => {
    const history = learnFromVisits([]);
    expect(history.sound).toMatchObject({ heard: 0, before: 0, after: 0, weight: 0.5 });
    // 0.4 / (1 - 0.6) ^ 0.5 = 0.63 > 0.5.
    expect(history.sound.rank(call(0.6, 0))[0]!.speciesId).toBe(MARSH);
    // Without the sound, the image stays first.
    expect(history.rank(call(0.6, 0))[0]!.speciesId).toBe(WILLOW);
  });

  it('never counts silence against a species', () => {
    const history = learnFromVisits([]);
    expect(history.sound.rank(call(0, 0))[0]!.speciesId).toBe(WILLOW);
    expect(
      history.sound.rank([
        { speciesId: WILLOW, score: 0.5 },
        { speciesId: MARSH, score: 0.4 },
      ])[0]!.speciesId,
    ).toBe(WILLOW);
  });

  it('learns a high weight from reviewed birds the sound found, and counts them', () => {
    const right = { seen: [], judged: [{ speciesId: MARSH, candidates: call(0.6, 0) }] };
    const history = learnFromVisits(times(10, right));
    expect(history.sound.weight).toBeGreaterThan(0.6);
    expect(history.sound.heard).toBe(10);
    expect(history.sound.after).toBe(10);
    expect(history.sound.before).toBe(0);
  });

  it('learns a low weight when the songs heard mislead', () => {
    const wrong = { seen: [], judged: [{ speciesId: WILLOW, candidates: call(0.6, 0) }] };
    expect(learnFromVisits(times(10, wrong)).sound.weight).toBeLessThan(0.4);
  });

  it('leaves the trust of the identification as it was without the sound', () => {
    const start = [...times(10, seen(TIT)), seen(NUTHATCH)];
    const bird = { speciesId: TIT, candidates: hesitation };
    const heardBird = { speciesId: TIT, candidates: hesitation.map(item => ({ ...item, sound: 0.3 })) };
    expect(learnFromVisits([...start, { seen: [], judged: [heardBird] }]).trust).toBeCloseTo(
      learnFromVisits([...start, { seen: [], judged: [bird] }]).trust,
      12,
    );
  });
});
