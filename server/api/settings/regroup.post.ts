import { defineHandler } from 'nitro/h3';
import { allVisitsChanged } from '../../utils/events';
import { applyRegrouping } from '../../utils/regroup';

/** Regroups the whole history with the saved rules. Visits locked by hand stay as they are. */
export default defineHandler(async event => {
  await requireAdmin(event);
  const sites = applyRegrouping();
  allVisitsChanged();
  return sites;
});
