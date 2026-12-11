import { defineHandler, getQuery, getRouterParam } from 'nitro/h3';
import { suggestSpecies } from '../../../utils/review';

/** The species suggested in one gesture to correct the visit's birds suggested as `from` (unnamed without it). */
export default defineHandler(async event => {
  await requireSession(event);

  const from = Number(getQuery(event).from) || null;
  const suggestions = await suggestSpecies(Number(getRouterParam(event, 'id')) || 0, from, 4, requestLocale(event));
  if (!suggestions) throw httpError(event, 404, 'errors.visitNotFound');
  return suggestions;
});
