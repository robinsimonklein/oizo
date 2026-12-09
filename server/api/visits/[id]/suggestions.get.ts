import { defineHandler, getRouterParam } from 'nitro/h3';
import { suggestSpecies } from '../../../utils/review';

/** The species suggested in one gesture to correct the visit. */
export default defineHandler(async event => {
  await requireSession(event);

  const suggestions = await suggestSpecies(Number(getRouterParam(event, 'id')) || 0, 4, requestLocale(event));
  if (!suggestions) throw httpError(event, 404, 'errors.visitNotFound');
  return suggestions;
});
