import { defineHandler, readBody } from 'nitro/h3';
import { consola } from 'consola';
import { hasModel } from '../../utils/classifier';
import { countReidentifiable, isReidentifying, reidentifySince } from '../../utils/identification';
import { reidentifyPeriod } from '../../utils/reidentify-period';

/** Identifies again the detections of the last days (`{ days }`), in the background. */
export default defineHandler(async event => {
  await requireAdmin(event);
  const since = reidentifyPeriod(((await readBody(event)) as { days?: unknown } | null)?.days);
  if (!since) throw httpError(event, 400, 'errors.daysInvalid');
  if (!hasModel()) throw httpError(event, 409, 'errors.modelNotInstalled');
  if (isReidentifying()) throw httpError(event, 409, 'errors.reidentifyRunning');

  const count = countReidentifiable(since);
  void reidentifySince(since).catch(error => consola.withTag('identify').error(error));
  return { count };
});
