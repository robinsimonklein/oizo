import { consola } from 'consola';
import { definePlugin } from 'nitro';
import { refreshMissingMonths } from '../utils/site-species';

// A placed site without GBIF's observations month by month (a site from before them, or GBIF did not answer) asks
// again at start, in the background, so that its visits can say how common their species are at that time of year.
export default definePlugin(() => {
  if (import.meta.prerender) return;

  const log = consola.withTag('site-species');
  refreshMissingMonths()
    .then(failures => {
      for (const { siteId, message } of failures) log.warn(`GBIF did not answer for site ${siteId}: ${message}`);
    })
    // In dev, before `pnpm db:push`.
    .catch(error => log.error(error));
});
