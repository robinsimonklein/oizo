import { defineHandler, getQuery } from 'nitro/h3';
import { MODEL_TIERS, type ModelTier } from '../../shared/utils/model';
import { removalBlocker, uninstallModel } from '../utils/model-download';

/** Uninstalls a downloaded model (`?tier=light|default|accurate`), unless it is the chosen one or the only one left. */
export default defineHandler(async event => {
  await requireAdmin(event);
  const { tier } = getQuery(event);
  if (!MODEL_TIERS.includes(tier as ModelTier)) throw httpError(event, 400, 'errors.modelUnknown');

  const blocker = removalBlocker(tier as ModelTier);
  if (blocker) throw httpError(event, blocker === 'errors.modelUnknown' ? 400 : 409, blocker);

  uninstallModel(tier as ModelTier);
  return { ok: true };
});
