import { defineHandler } from 'nitro/h3';
import { listStationChoices } from '../utils/weather-stations';

/** The stations of the connected services, to link one to a site. */
export default defineHandler(async event => {
  await requireAdmin(event);
  return listStationChoices();
});
