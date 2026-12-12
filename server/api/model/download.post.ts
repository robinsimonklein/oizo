import { defineHandler, getQuery } from 'nitro/h3';
import { z } from 'zod';
import { MODEL_TIERS } from '../../../shared/utils/model';
import { modelSpec } from '../../utils/model-catalog';
import { startModelDownload } from '../../utils/model-download';

const querySchema = z.object({ tier: z.enum(MODEL_TIERS).optional() });

/** Downloads a published model (`?tier=light|default|accurate`), by default the chosen one. */
export default defineHandler(async event => {
  await requireAdmin(event);
  const query = querySchema.safeParse(getQuery(event));
  if (!query.success) throw httpError(event, 400, 'errors.modelUnknown');
  const { tier } = query.data;
  if (tier && !modelSpec(tier)) throw httpError(event, 400, 'errors.modelUnknown');

  startModelDownload(tier);
  return { ok: true };
});
