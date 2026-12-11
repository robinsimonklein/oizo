import species from '../database/species.json';

/**
 * Every class of the model, "Unknown" included: the list used when a site has no position to narrow it down.
 */
export const ALL_CLASSES = species.map((_, index) => index);

/** The model's probability for each class, from its raw outputs (softmax, computed relative to the maximum to stay stable). */
export const probabilities = (logits: ArrayLike<number>) => {
  const values = Array.from(logits);
  const max = values.reduce((highest, value) => Math.max(highest, value), -Infinity);
  const exps = values.map(value => Math.exp(value - max));
  const total = exps.reduce((sum, value) => sum + value, 0);
  return exps.map(value => value / total);
};

/**
 * The mean probability of each class over several images of the same bird: one image can mislead the model (a blurred
 * wing, a bird seen from behind), several seldom agree on the wrong species.
 */
export const meanProbabilities = (vectors: number[][]) =>
  vectors[0]!.map((_, index) => vectors.reduce((sum, vector) => sum + vector[index]!, 0) / vectors.length);

/**
 * The most probable allowed classes among probabilities, best first. They stay the ones the model gave over all
 * classes: if it leans towards a species from elsewhere, the scores stay low and the detection stays unnamed or "to
 * review".
 */
export const topProbabilities = (values: number[], allowed = ALL_CLASSES, count = 3) =>
  [...allowed]
    .sort((a, b) => values[b]! - values[a]!)
    .slice(0, count)
    .map(index => ({ index, score: values[index]! }));

/** The most probable allowed classes from the model's raw outputs, best first (see `topProbabilities`). */
export const topClasses = (logits: ArrayLike<number>, allowed = ALL_CLASSES, count = 3) =>
  topProbabilities(probabilities(logits), allowed, count);

/** The most probable allowed class, and its probability (see `topClasses`). */
export const bestClass = (logits: ArrayLike<number>, allowed = ALL_CLASSES) => topClasses(logits, allowed, 1)[0]!;
