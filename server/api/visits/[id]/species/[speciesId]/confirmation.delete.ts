import { defineHandler } from 'nitro/h3';

/** Takes back the confirmation of one of a visit's species: its birds go back to the model's word. */
export default defineHandler(async event => {
  await requireSession(event);

  const id = await routeId(event);
  const changed = visitChange(id);
  const done = await unconfirmSpecies(id, await routeId(event, 'speciesId'));
  if (!done) throw httpError(event, 404, 'errors.visitOrSpeciesNotFound');
  changed();
  return { ok: true };
});
