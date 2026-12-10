import { defineHandler, getQuery } from 'nitro/h3';
import { countReidentifiable, isReidentifying } from '../../utils/identification';
import { reidentifyPeriod } from '../../utils/reidentify-period';

/** How many detections of the last days (`?days=`) a re-identification would go over, and whether one is running. */
export default defineHandler(async event => {
  await requireAdmin(event);
  const since = reidentifyPeriod(getQuery(event).days);
  if (!since) throw httpError(event, 400, 'errors.daysInvalid');
  return { count: countReidentifiable(since), running: isReidentifying() };
});
