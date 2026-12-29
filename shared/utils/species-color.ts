/**
 * One color per species, for the stacked charts and a visit's timeline. Beyond that, the other species are grouped in
 * gray. A usual species of the installation holds one of them for good (its `color`, a slot from 1), so that it is the
 * same on every screen; the colors nobody present holds go to the other species, in ranking order.
 */
export const SPECIES_COLORS = [1, 2, 3, 4, 5, 6].map(index => `var(--species-${index})`);
export const OTHER_COLOR = 'var(--species-other)';

/** The slot each species holds, among those given. */
export const colorSlots = (species: { id: number | null; color?: number | null }[]) =>
  new Map(species.flatMap(({ id, color }) => (id !== null && color ? [[id, color] as const] : [])));

/**
 * The colored species and the color of each, in the order of the ranking. A species keeps the color of its slot
 * wherever it ranks; the others take the colors left, the first of the ranking first.
 */
export const speciesColors = (speciesIds: number[], slots: Map<number, number> = new Map()) => {
  const free = new Set(SPECIES_COLORS.keys());
  const taken = new Map<number, number>();
  for (const id of speciesIds) {
    const index = (slots.get(id) ?? 0) - 1;
    if (!free.delete(index)) continue;
    taken.set(id, index);
  }
  for (const id of speciesIds) {
    if (taken.has(id)) continue;
    const [index] = free;
    if (index === undefined) break;
    free.delete(index);
    taken.set(id, index);
  }
  return new Map(speciesIds.flatMap(id => (taken.has(id) ? [[id, SPECIES_COLORS[taken.get(id)!]!] as const] : [])));
};

/** A species takes a free color once it has come this many times: a bird named once by mistake does not. */
export const COLOR_MIN_VISITS = 3;
/** With every color held, a species takes the place of the least seen holder once it has come this many times more. */
export const COLOR_TAKEOVER = 2;

/**
 * Who holds which color, from who held one and how many visits each species has: a holder keeps its color as long as
 * it has visits, whatever its rank, so that colors do not move as the ranking does. The free ones go to the most seen
 * species without one; with none left, only a species seen far more often than the least seen holder takes its place.
 */
export const assignColorSlots = (visits: Map<number, number>, held: Map<number, number>) => {
  const slots = new Map([...held].filter(([id]) => (visits.get(id) ?? 0) > 0));
  const waiting = [...visits]
    .filter(([id, count]) => !slots.has(id) && count >= COLOR_MIN_VISITS)
    .sort((a, b) => b[1] - a[1] || a[0] - b[0]);
  for (const [id, count] of waiting) {
    const used = new Set(slots.values());
    const free = SPECIES_COLORS.map((_, index) => index + 1).find(slot => !used.has(slot));
    if (free !== undefined) {
      slots.set(id, free);
      continue;
    }
    const [weakest, slot] = [...slots].reduce((least, holder) =>
      visits.get(holder[0])! < visits.get(least[0])! ? holder : least,
    );
    if (count < COLOR_TAKEOVER * visits.get(weakest)!) break;
    slots.delete(weakest);
    slots.set(id, slot);
  }
  return slots;
};
