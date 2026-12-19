import { defineHandler, readValidatedBody } from 'nitro/h3';
import { z } from 'zod';
import { mergeVisits } from '../../../utils/visit-actions';

const bodySchema = z.object({ otherId: z.number().int().positive() });

/** Merges visit `otherId` (same site) into this one. */
export default defineHandler(async event => {
  await requireSession(event);

  const body = await readValidatedBody(event, bodySchema);

  const id = await routeId(event);
  const changed = visitChange(id);
  if (!mergeVisits(id, body.otherId)) {
    throw httpError(event, 409, 'errors.cannotMerge');
  }
  changed();
  return { ok: true };
});
