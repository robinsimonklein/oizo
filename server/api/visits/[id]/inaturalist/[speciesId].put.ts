import { defineHandler } from 'nitro/h3';

/** Tells iNaturalist the species a bird already sent was corrected to. */
export default defineHandler(async event => {
  await requireAdmin(event);
  await identifyOnInaturalist(event, await routeId(event), await routeId(event, 'speciesId'));
  return { ok: true };
});
