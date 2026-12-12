import { defineHandler, getQuery } from 'nitro/h3';
import { z } from 'zod';
import { MODEL_TIERS } from '../../shared/utils/model';
import { removalBlocker, uninstallModel } from '../utils/model-download';

const querySchema = z.object({ tier: z.enum(MODEL_TIERS) });

/** Uninstalls a downloaded model (`?tier=light|default|accurate`), unless it is the chosen one or the only one left. */
export default defineHandler(async event => {
  await requireAdmin(event);
  const query = querySchema.safeParse(getQuery(event));
  if (!query.success) throw httpError(event, 400, 'errors.modelUnknown');
  const { tier } = query.data;

  const blocker = removalBlocker(tier);
  if (blocker) throw httpError(event, blocker === 'errors.modelUnknown' ? 400 : 409, blocker);

  uninstallModel(tier);
  return { ok: true };
});
