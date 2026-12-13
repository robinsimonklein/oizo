import { consola } from 'consola';
import { definePlugin } from 'nitro';
import { updateVisitGaps } from '../utils/visit-gap';

// The automatic gaps are computed every hour (`visit-gap` task): once more at start, so that a new version or a
// restored database does not wait for it.
export default definePlugin(() => {
  if (import.meta.prerender) return;

  try {
    updateVisitGaps();
  } catch (error) {
    // In dev, before `pnpm db:push`.
    consola.withTag('visit-gap').error(error);
  }
});
