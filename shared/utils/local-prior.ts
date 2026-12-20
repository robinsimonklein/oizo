// What a site's own history says when the model hesitates between species. Nothing here is tuned by hand: how much a
// species never seen on the site gives way comes from the diversity of the site, and how much the history counts
// against the image comes from the birds its users confirmed or corrected. See "What the site already knows" in
// `docs/how-it-works.md`.
//
// No import here: `scripts/evaluate-local-prior.mjs` loads this file as it is.

/** A species the model sees in a bird, with the probability it gives it. */
export type Candidate = { speciesId: number; score: number };

/** A visit, with the species that are certain in it, and its birds the model hesitated on that were set by hand. */
export type PastVisit = {
  seen: number[];
  judged: { speciesId: number; candidates: Candidate[] }[];
};

/**
 * Fisher's alpha, the diversity index of ecologists: the α of `S = α ln(1 + N / α)`, for S species in N sightings.
 * Low where the same few species keep coming, high where new ones keep turning up, infinite while every sighting was
 * of another species (nothing can be said yet).
 */
export const fisherAlpha = (species: number, sightings: number) => {
  if (species >= sightings) return Infinity;
  // With x = N / (N + α), S / N = -ln(1 - x) (1 - x) / x, which goes down from 1 to 0 as x goes from 0 to 1.
  let [low, high] = [0, 1];
  for (;;) {
    const x = (low + high) / 2;
    // The two bounds are neighboring numbers: no closer solution.
    if (x === low || x === high) return (sightings * (1 - x)) / x;
    if ((-Math.log1p(-x) * (1 - x)) / x > species / sightings) low = x;
    else high = x;
  }
};

/**
 * How much more each species is expected than one never seen on the site, from its number of sightings: the pseudo-count
 * every species starts with (additive smoothing) is the site's diversity. 1 for a species never seen: never 0.
 */
const expectation = (sightings: ReadonlyMap<number, number>) => {
  const total = [...sightings.values()].reduce((sum, value) => sum + value, 0);
  const alpha = fisherAlpha(sightings.size, total);
  return (speciesId: number) => 1 + (sightings.get(speciesId) ?? 0) / alpha;
};

// Steps the trust is averaged over, between 0 and 1: the precision of an integral, not a setting.
const TRUSTS = Array.from({ length: 101 }, (_, step) => step / 100);

/** The mean trust, given the log-likelihood of each (Bayes, with no trust more likely than another to begin with). */
const meanTrust = (logLikelihoods: number[]) => {
  const highest = Math.max(...logLikelihoods);
  const weights = logLikelihoods.map(value => Math.exp(value - highest));
  const total = weights.reduce((sum, value) => sum + value, 0);
  return weights.reduce((sum, value, index) => sum + value * TRUSTS[index]!, 0) / total;
};

/** The candidates, the likeliest first once the site's history is heard. They keep the model's own probabilities. */
const arbitrate = (candidates: Candidate[], expected: (_speciesId: number) => number, trust: number) => {
  const weigh = ({ speciesId, score }: Candidate) => score * expected(speciesId) ** trust;
  return [...candidates].sort((a, b) => weigh(b) - weigh(a));
};

/**
 * What a site's past visits, oldest first, teach. `trust` is how much its history counts against the image, from 0 (not
 * at all) to 1 (as much as the image): each bird set by hand after the model hesitated says which trust would have
 * found its species, with only what was known before its visit. `model` and `local` count the birds the model alone, and
 * the model with the history, had right, judged the same way.
 */
export const learnFromVisits = (visits: PastVisit[]) => {
  const sightings = new Map<number, number>();
  const logLikelihoods = TRUSTS.map(() => 0);
  const result = { judged: 0, model: 0, local: 0 };

  for (const { seen, judged } of visits) {
    if (judged.length) {
      const expected = expectation(sightings);
      const trust = meanTrust(logLikelihoods);
      for (const { speciesId, candidates } of judged) {
        result.judged++;
        if (arbitrate(candidates, () => 1, 0)[0]?.speciesId === speciesId) result.model++;
        if (arbitrate(candidates, expected, trust)[0]?.speciesId === speciesId) result.local++;
      }

      // The birds of one species in one visit are often the same bird, tracked again: they weigh as one.
      for (const species of new Set(judged.map(bird => bird.speciesId))) {
        const birds = judged.filter(
          bird => bird.speciesId === species && bird.candidates.some(({ speciesId }) => speciesId === species),
        );
        for (const { candidates } of birds) {
          TRUSTS.forEach((trust, index) => {
            const weights = candidates.map(item => ({
              own: item.speciesId === species,
              weight: item.score * expected(item.speciesId) ** trust,
            }));
            const total = weights.reduce((sum, { weight }) => sum + weight, 0);
            const right = weights.find(({ own }) => own)!.weight;
            logLikelihoods[index]! += Math.log(right / total) / birds.length;
          });
        }
      }
    }
    for (const speciesId of seen) sightings.set(speciesId, (sightings.get(speciesId) ?? 0) + 1);
  }

  const expected = expectation(sightings);
  const trust = meanTrust(logLikelihoods);
  return {
    ...result,
    trust,
    sightings,
    /** The species of a bird the model hesitates on, the likeliest first. */
    rank: (candidates: Candidate[]) => arbitrate(candidates, expected, trust),
  };
};
