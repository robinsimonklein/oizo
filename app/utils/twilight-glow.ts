const veil = (color: string, percent: number) => `color-mix(in oklab, ${color} ${percent}%, transparent)`;
const ROSE = 'var(--sky-rose)';
const MAUVE = 'color-mix(in oklab, var(--sky-rose), var(--sky-night))';

/**
 * The light of the sky at dawn or dusk, in the top corner on the sun's side: the east on the left, the west on the
 * right. `size` is how far it reaches (width, then height), `strength` how marked it is, out of 1.
 */
export const twilightGlow = (twilight: 'dawn' | 'dusk', size: string, strength = 1) => {
  const [corner, near, far] =
    twilight === 'dawn'
      ? ['0 0', veil('var(--sky-amber)', 40 * strength), veil(ROSE, 20 * strength)]
      : ['100% 0', veil('var(--sky-ember)', 34 * strength), veil(MAUVE, 20 * strength)];
  return `radial-gradient(${size} at ${corner}, ${near}, ${far} 45%, transparent)`;
};
