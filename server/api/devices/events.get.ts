import { createEventStream, defineHandler } from 'nitro/h3';
import { onDeviceReport } from '../../utils/devices';

/** Each device as it reports (server-sent events, `report`), for the "System" screen to follow live. */
export default defineHandler(async event => {
  await requireAdmin(event);

  const stream = createEventStream(event);
  const stop = onDeviceReport(device => void stream.push({ event: 'report', data: JSON.stringify(device) }));
  stream.onClosed(stop);
  return stream.send();
});
