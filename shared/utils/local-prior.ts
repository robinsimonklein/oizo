// What a site's own history says when the model hesitates between species, and what the sound heard during the visit
// would add. Nothing here is tuned by hand: how much a species never seen on the site gives way comes from the
// diversity of the site, and how much the history and the sound count against the image come from the birds its users
// confirmed or corrected. See "What the site already knows" and "Birds heard" in `docs/how-it-works.md`.
//
// No import here: `scripts/evaluate-local-prior.mjs` loads this file as it is.

/**
 * A species the model sees in a bird, with the probability it gives it, and the best score the sound model gave it
 * during the bird's visit (none when the visit was not listened to, 0 when nothing of it was heard).
 */
export type Candidate = { speciesId: number; score: number; sound?: number };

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

// Steps the trust and the sound's weight are averaged over, between 0 and 1: the precision of an integral, not a
// setting.
const TRUSTS = Array.from({ length: 101 }, (_, step) => step / 100);
const WEIGHTS = TRUSTS;

/** The mean trust, given the log-likelihood of each (Bayes, with no trust more likely than another to begin with). */
const meanTrust = (logLikelihoods: number[]) => {
  const highest = Math.max(...logLikelihoods);
  const weights = logLikelihoods.map(value => Math.exp(value - highest));
  const total = weights.reduce((sum, value) => sum + value, 0);
  return weights.reduce((sum, value, index) => sum + value * TRUSTS[index]!, 0) / total;
};

/** The mean trust and sound weight, given the log-likelihood of each pair (`[trust][weight]`), as `meanTrust`. */
const meanPair = (logLikelihoods: number[][]) => {
  const highest = Math.max(...logLikelihoods.flat());
  let [total, trust, weight] = [0, 0, 0];
  logLikelihoods.forEach((row, t) =>
    row.forEach((value, w) => {
      const likelihood = Math.exp(value - highest);
      total += likelihood;
      trust += likelihood * TRUSTS[t]!;
      weight += likelihood * WEIGHTS[w]!;
    }),
  );
  return { trust: trust / total, weight: weight / total };
};

// The sound model's scores are FP16: the closest they come to 1 without reaching it.
const FP16_BELOW_ONE = 1 - 2 ** -11;

/**
 * How much the sound raises a species: 1 / (1 - s) for its best score s, to the sound's weight. 1 when it was not heard
 * (s = 0): silence never counts against a species, a bird can stay quiet. Nothing above 1 for a species the image does
 * not see: the sound only reorders the image's own candidates.
 */
export const soundFactor = (sound: number | undefined, weight: number) =>
  (1 / (1 - Math.min(Math.max(sound ?? 0, 0), FP16_BELOW_ONE))) ** weight;

/**
 * The candidates, the likeliest first once the site's history (and, with a weight, the sound) is heard. They keep the
 * model's own probabilities.
 */
const arbitrate = (candidates: Candidate[], expected: (_speciesId: number) => number, trust: number, weight = 0) => {
  const weigh = ({ speciesId, score, sound }: Candidate) =>
    score * expected(speciesId) ** trust * soundFactor(sound, weight);
  return [...candidates].sort((a, b) => weigh(b) - weigh(a));
};

/** Whether the sound says something of a bird: one of its candidates was heard. */
const heard = (candidates: Candidate[]) => candidates.some(({ sound }) => (sound ?? 0) > 0);

/**
 * What a site's past visits, oldest first, teach. `trust` is how much its history counts against the image, from 0 (not
 * at all) to 1 (as much as the image): each bird set by hand after the model hesitated says which trust would have
 * found its species, with only what was known before its visit. `model` and `local` count the birds the model alone, and
 * the model with the history, had right, judged the same way.
 *
 * `sound` is the same for the sound heard during the visits, not used to identify yet: its `weight` (0 to 1) is learned
 * with a trust of its own, on the same birds; `heard` counts those of them whose candidates the sound said something
 * of, `before` and `after` those the model with the history had right, without and with the sound.
 */
export const learnFromVisits = (visits: PastVisit[]) => {
  const sightings = new Map<number, number>();
  const logLikelihoods = TRUSTS.map(() => 0);
  // The same, for each sound weight, from the birds whose candidates were heard: the others weigh the same whatever
  // the weight, their part is the line above.
  const soundLikelihoods = TRUSTS.map(() => WEIGHTS.map(() => 0));
  const result = { judged: 0, model: 0, local: 0 };
  const sound = { heard: 0, before: 0, after: 0 };
  const pair = () => {
    const joint = soundLikelihoods.map((row, t) => row.map(value => value + logLikelihoods[t]!));
    return meanPair(joint);
  };

  for (const { seen, judged } of visits) {
    if (judged.length) {
      const expected = expectation(sightings);
      const trust = meanTrust(logLikelihoods);
      const withSound = judged.some(({ candidates }) => heard(candidates)) ? pair() : undefined;
      for (const { speciesId, candidates } of judged) {
        result.judged++;
        if (arbitrate(candidates, () => 1, 0)[0]?.speciesId === speciesId) result.model++;
        const local = arbitrate(candidates, expected, trust)[0]?.speciesId === speciesId;
        if (local) result.local++;
        if (withSound && heard(candidates)) {
          sound.heard++;
          if (local) sound.before++;
          if (arbitrate(candidates, expected, withSound.trust, withSound.weight)[0]?.speciesId === speciesId)
            sound.after++;
        }
      }

      // The birds of one species in one visit are often the same bird, tracked again: they weigh as one.
      for (const species of new Set(judged.map(bird => bird.speciesId))) {
        const birds = judged.filter(
          bird => bird.speciesId === species && bird.candidates.some(({ speciesId }) => speciesId === species),
        );
        // The probability the candidates give the right species, once the history and the sound are heard.
        const likelihood = (candidates: Candidate[], trust: number, weight: number) => {
          const weights = candidates.map(item => ({
            own: item.speciesId === species,
            weight: item.score * expected(item.speciesId) ** trust * soundFactor(item.sound, weight),
          }));
          const total = weights.reduce((sum, { weight }) => sum + weight, 0);
          return weights.find(({ own }) => own)!.weight / total;
        };
        for (const { candidates } of birds) {
          if (heard(candidates))
            TRUSTS.forEach((trust, t) =>
              WEIGHTS.forEach((weight, w) => {
                soundLikelihoods[t]![w]! += Math.log(likelihood(candidates, trust, weight)) / birds.length;
              }),
            );
          // Without the sound, as the identification ranks today.
          TRUSTS.forEach((trust, t) => {
            const value = Math.log(likelihood(candidates, trust, 0)) / birds.length;
            logLikelihoods[t]! += value;
            // A heard bird's sound-free part is already in its own line: taken back, it is not counted twice.
            if (heard(candidates)) soundLikelihoods[t]!.forEach((_, w) => (soundLikelihoods[t]![w]! -= value));
          });
        }
      }
    }
    for (const speciesId of seen) sightings.set(speciesId, (sightings.get(speciesId) ?? 0) + 1);
  }

  const expected = expectation(sightings);
  const trust = meanTrust(logLikelihoods);
  const withSound = pair();
  return {
    ...result,
    trust,
    sightings,
    /** The species of a bird the model hesitates on, the likeliest first. */
    rank: (candidates: Candidate[]) => arbitrate(candidates, expected, trust),
    sound: {
      ...sound,
      ...withSound,
      /** The same with the sound heard during its visit, as it would rank once the sound is used. */
      rank: (candidates: Candidate[]) => arbitrate(candidates, expected, withSound.trust, withSound.weight),
    },
  };
};
