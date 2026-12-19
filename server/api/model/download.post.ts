import { defineHandler, getValidatedQuery } from 'nitro/h3';
import { z } from 'zod';
import { MODEL_IDS } from '../../../shared/utils/model';
import { modelSpec } from '../../utils/model-catalog';
import { startModelDownload } from '../../utils/model-download';

const querySchema = z.object({ model: z.enum(MODEL_IDS).optional() });

/** Downloads a published model (`?model=` one of `MODEL_IDS`), by default the chosen one. */
export default defineHandler(async event => {
  await requireAdmin(event);
  const { model } = await getValidatedQuery(event, querySchema, refusedAs(event, 'errors.modelUnknown'));
  if (model && !modelSpec(model)) throw httpError(event, 400, 'errors.modelUnknown');

  startModelDownload(model);
  return { ok: true };
});
