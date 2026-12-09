import { defineHandler } from 'nitro/h3';

export default defineHandler(async event => {
  await requireAdmin(event);
  return appStatus(translatorFor(event));
});
