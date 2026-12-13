import { defineHandler } from 'nitro/h3';
import { visitGaps } from '../../utils/visit-gap';

/** Each site's automatic gap, and the one its visits follow. */
export default defineHandler(async event => {
  await requireAdmin(event);
  return visitGaps();
});
