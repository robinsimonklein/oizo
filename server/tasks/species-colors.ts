import { defineTask } from 'nitro/task';
import { updateSpeciesColors } from '../utils/species-colors';

export default defineTask({
  meta: { name: 'species-colors', description: 'Gives the usual species the color they keep on every screen' },
  run: () => ({ result: updateSpeciesColors() }),
});
