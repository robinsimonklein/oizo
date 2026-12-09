import france from '../database/france.json';
import species from '../database/species.json';

const inFrance = new Set(france);

/**
 * The proposed classes: the species regularly seen in metropolitan France, and "Unknown".
 * The list is maintained by hand, for lack of an embedded reference: to correct as needed.
 */
export const ALLOWED_CLASSES = species.flatMap(({ en }, index) =>
  inFrance.has(en) || en === 'Unknown' ? [index] : [],
);

/**
 * The most probable allowed class. Its probability stays the one the model gave over all classes: if it
 * leans towards a species from elsewhere, the score stays low and the detection stays unnamed or "to review".
 */
export const bestClass = (logits: ArrayLike<number>, allowed = ALLOWED_CLASSES) => {
  const values = Array.from(logits);
  const index = allowed.reduce(
    (best, candidate) => (values[candidate]! > values[best]! ? candidate : best),
    allowed[0]!,
  );
  // Softmax, computed relative to the maximum to stay stable.
  const max = values.reduce((highest, value) => Math.max(highest, value), -Infinity);
  const total = values.reduce((sum, value) => sum + Math.exp(value - max), 0);

  return { index, score: Math.exp(values[index]! - max) / total };
};
