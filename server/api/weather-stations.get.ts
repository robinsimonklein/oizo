import { defineHandler } from 'nitro/h3';

/** The stations of the connected services, to link one to a site. */
export default defineHandler(async event => {
  await requireAdmin(event);
  return listStationChoices();
});
