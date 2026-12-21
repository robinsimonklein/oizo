import { defineHandler } from 'nitro/h3';

/** Sends one species of a visit to iNaturalist, in the name of the connected account. */
export default defineHandler(async event => {
  const { user } = await requireAdmin(event);
  const id = await routeId(event);
  await sendToInaturalist(event, id, await routeId(event, 'speciesId'), user.id);
  return inaturalistVisit(event, id);
});
