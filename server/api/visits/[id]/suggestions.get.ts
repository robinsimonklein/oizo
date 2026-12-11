import { defineHandler, getQuery, getRouterParam } from 'nitro/h3';
import type { ReviewChoices } from '../../../../shared/utils/visit';
import { referenceOf, suggestSpecies } from '../../../utils/review';

/**
 * What it takes to review the visit's birds suggested as `from` (unnamed without it): the species suggested in one
 * gesture to correct them, each with a picture taken here to compare with, and that of `from` itself.
 */
export default defineHandler(async (event): Promise<ReviewChoices> => {
  await requireSession(event);

  const visitId = Number(getRouterParam(event, 'id')) || 0;
  const from = Number(getQuery(event).from) || null;
  const suggestions = await suggestSpecies(visitId, from, 4, requestLocale(event));
  if (!suggestions) throw httpError(event, 404, 'errors.visitNotFound');
  return {
    referenceId: from ? referenceOf(from, visitId) : null,
    suggestions: suggestions.map(suggestion => ({ ...suggestion, referenceId: referenceOf(suggestion.id, visitId) })),
  };
});
