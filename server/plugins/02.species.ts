import { consola } from 'consola';
import { definePlugin } from 'nitro';
import { seedSpecies } from '../utils/species';

export default definePlugin(() => {
  if (import.meta.prerender) return;

  try {
    seedSpecies();
  } catch (error) {
    // In dev, before `pnpm db:push`: identification will redo it.
    consola.withTag('species').error(error);
  }
});
