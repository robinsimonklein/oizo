import { defineHandler, readValidatedBody } from 'nitro/h3';
import { z } from 'zod';
import { splitVisit } from '../../../utils/visit-actions';

const bodySchema = z.object({ detectionId: z.string().min(1) });

/** Splits the visit before a detection: that one and the following ones form a new visit. */
export default defineHandler(async event => {
  await requireSession(event);

  const body = await readValidatedBody(event, bodySchema);

  const visitId = await routeId(event);
  const changed = visitChange(visitId);
  const id = splitVisit(visitId, body.detectionId);
  if (id === undefined) throw httpError(event, 409, 'errors.cannotSplit');
  changed();
  return { id };
});
