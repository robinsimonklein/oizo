import { defineHandler, getValidatedQuery } from 'nitro/h3';
import { z } from 'zod';
import { MODEL_IDS } from '../../shared/utils/model';
import { removalBlocker, uninstallModel } from '../utils/model-download';

const querySchema = z.object({ model: z.enum(MODEL_IDS) });

/** Uninstalls a downloaded model (`?model=` one of `MODEL_IDS`), unless it is the chosen one or the only one left. */
export default defineHandler(async event => {
  await requireAdmin(event);
  const { model } = await getValidatedQuery(event, querySchema, refusedAs(event, 'errors.modelUnknown'));

  const blocker = removalBlocker(model);
  if (blocker) throw httpError(event, blocker === 'errors.modelUnknown' ? 400 : 409, blocker);

  uninstallModel(model);
  return { ok: true };
});
