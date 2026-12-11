import species from '../database/species.json';

/**
 * Every class of the model, "Unknown" included: the list used when a site has no position to narrow it down.
 */
export const ALL_CLASSES = species.map((_, index) => index);

/**
 * The most probable allowed classes, best first. Their probabilities stay the ones the model gave over all classes:
 * if it leans towards a species from elsewhere, the scores stay low and the detection stays unnamed or "to review".
 */
export const topClasses = (logits: ArrayLike<number>, allowed = ALL_CLASSES, count = 3) => {
  const values = Array.from(logits);
  // Softmax, computed relative to the maximum to stay stable.
  const max = values.reduce((highest, value) => Math.max(highest, value), -Infinity);
  const total = values.reduce((sum, value) => sum + Math.exp(value - max), 0);

  return [...allowed]
    .sort((a, b) => values[b]! - values[a]!)
    .slice(0, count)
    .map(index => ({ index, score: Math.exp(values[index]! - max) / total }));
};

/** The most probable allowed class, and its probability (see `topClasses`). */
export const bestClass = (logits: ArrayLike<number>, allowed = ALL_CLASSES) => topClasses(logits, allowed, 1)[0]!;
