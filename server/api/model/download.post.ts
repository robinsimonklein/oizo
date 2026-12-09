import { defineHandler, getQuery } from 'nitro/h3';
import { MODEL_TIERS, type ModelTier } from '../../../shared/utils/model';
import { modelSpec } from '../../utils/model-catalog';
import { startModelDownload } from '../../utils/model-download';

/** Downloads a published model (`?tier=light|default|accurate`), by default the chosen one. */
export default defineHandler(async event => {
  await requireAdmin(event);
  const { tier } = getQuery(event);
  if (tier !== undefined && !MODEL_TIERS.includes(tier as ModelTier))
    throw httpError(event, 400, 'errors.modelUnknown');
  if (tier && !modelSpec(tier as ModelTier)) throw httpError(event, 400, 'errors.modelUnknown');

  startModelDownload(tier as ModelTier | undefined);
  return { ok: true };
});
