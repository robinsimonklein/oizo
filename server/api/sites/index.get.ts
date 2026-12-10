import { defineHandler } from 'nitro/h3';

export default defineHandler(async event => {
  await requireSession(event);
  return listSites(translatorFor(event));
});
