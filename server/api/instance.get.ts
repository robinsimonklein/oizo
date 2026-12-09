import { defineHandler } from 'nitro/h3';

/** What every signed-in account needs to know about the instance. */
export default defineHandler(async event => {
  await requireSession(event);
  return { frigateReadOnly: isFrigateReadOnly() };
});
