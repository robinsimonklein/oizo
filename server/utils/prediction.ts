/** A species the model suggests (its English name, null for a class that is no species), with its probability. */
export type Prediction = { species: string | null; score: number };

/**
 * The most probable allowed species, best first. Their probabilities stay the ones the model gave over all its classes:
 * if it leans towards a species from elsewhere, the scores stay low and the detection stays unnamed or "to review".
 * The classes of the same species add up. A class that is no species is always allowed: when it comes first, the
 * bird stays unnamed.
 *
 * `classes` gives the species of each output (`model-classes.ts`); without `allowed`, every species is.
 */
export const rankSpecies = (
  logits: ArrayLike<number>,
  classes: readonly (string | null)[],
  allowed?: ReadonlySet<string>,
  count = 3,
): Prediction[] => {
  const values = Array.from(logits);
  // Softmax, computed relative to the maximum to stay stable.
  const max = values.reduce((highest, value) => Math.max(highest, value), -Infinity);
  const total = values.reduce((sum, value) => sum + Math.exp(value - max), 0);

  const scores = new Map<string | null, number>();
  values.forEach((value, index) => {
    const species = classes[index] ?? null;
    if (species !== null && allowed && !allowed.has(species)) return;
    scores.set(species, (scores.get(species) ?? 0) + Math.exp(value - max) / total);
  });

  return [...scores]
    .sort((a, b) => b[1] - a[1])
    .slice(0, count)
    .map(([species, score]) => ({ species, score }));
};
