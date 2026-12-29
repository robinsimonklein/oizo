import { defineHandler } from 'nitro/h3';

/** What the saved grouping rules would make of the history, compared with the visits as they are. Changes nothing. */
export default defineHandler(async event => {
  await requireAdmin(event);
  return previewRegrouping();
});
