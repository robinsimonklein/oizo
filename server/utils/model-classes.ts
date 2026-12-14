import europe from '../database/classes/europe.json';
import world from '../database/classes/world.json';
import type { ModelRegion } from '../../shared/utils/model';

/**
 * The classes of the models of each region, in the order of their outputs: the species of each one (its English name
 * in `species.json`), null for a class that is no species (the European models' "Unknown"). Several classes can be the
 * same species: the IOC list has merged some that iNaturalist 2021 told apart. `scripts/model/` builds these lists.
 */
const CLASSES: Record<ModelRegion, readonly (string | null)[]> = {
  europe: europe.map(entry => entry.species),
  world: world.map(entry => entry.species),
};

export const modelClasses = (region: ModelRegion) => CLASSES[region];

const speciesOf = (classes: readonly (string | null)[]) => new Set(classes.filter(name => name !== null));
const SPECIES: Record<ModelRegion, ReadonlySet<string>> = {
  europe: speciesOf(CLASSES.europe),
  world: speciesOf(CLASSES.world),
};

/** The species the models of a region can recognize, by English name. */
export const regionSpecies = (region: ModelRegion) => SPECIES[region];
