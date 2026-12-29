import { defineHandler } from 'nitro/h3';

/** The machines of the installation and their last measurements, for the "System" screen. */
export default defineHandler(async event => {
  await requireAdmin(event);
  return listDevices();
});
