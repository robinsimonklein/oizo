import { defineHandler, getValidatedQuery } from 'nitro/h3';
import { z } from 'zod';
import type { ReviewChoices } from '../../../../shared/utils/visit';
import { referenceOf, suggestSpecies } from '../../../utils/review';

/**
 * What it takes to review the visit's birds suggested as `from` (unnamed without it): the species suggested in one
 * gesture to correct them, each with a picture taken here to compare with, and that of `from` itself.
 */
const querySchema = z.object({ from: optionalIdSchema });

export default defineHandler(async (event): Promise<ReviewChoices> => {
  await requireSession(event);

  const visitId = await routeId(event);
  const from = (await getValidatedQuery(event, querySchema)).from ?? null;
  const suggestions = await suggestSpecies(visitId, from, 4, requestLocale(event));
  if (!suggestions) throw httpError(event, 404, 'errors.visitNotFound');
  return {
    referenceId: from ? referenceOf(from, visitId) : null,
    suggestions: suggestions.map(suggestion => ({ ...suggestion, referenceId: referenceOf(suggestion.id, visitId) })),
  };
});
