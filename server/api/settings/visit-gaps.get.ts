import { defineHandler } from 'nitro/h3';

/** Each site's automatic gap, and the one its visits follow. */
export default defineHandler(async event => {
  await requireAdmin(event);
  return visitGaps();
});
