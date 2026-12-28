import { consola } from 'consola';
import { camerasUnreachable, forgetCameras, recordCameras } from '../camera-state';
import { recordReport } from '../devices';
import { getSettings } from '../settings';
import { fetchFrigateStats } from './frigate';
import { hostReport } from './host';
import { reportFailure } from '../jobs';

const logger = consola.withTag('monitor');

// A Frigate that stops answering is only reported once, not every minute.
let frigateDown = false;

/**
 * Reads the state of the application's server and of Frigate's, and keeps both. Devices with an agent report by
 * themselves, on the broker (`recordAgentMessage`). Returns the number of devices read.
 */
export const sampleDevices = async (now = new Date()) => {
  recordReport('oizo', 'oizo', 'Oizo', hostReport(now.getTime()), now);

  const { frigateUrl } = getSettings();
  if (!frigateUrl) {
    forgetCameras();
    return 1;
  }
  try {
    const report = await fetchFrigateStats(frigateUrl);
    recordCameras(report.cameras);
    recordReport('frigate', 'frigate', 'Frigate', report, now);
    frigateDown = false;
    return 2;
  } catch (error) {
    camerasUnreachable();
    reportFailure(error, 'Frigate');
    // Its device keeps its last report, and shows as offline by itself.
    if (!frigateDown)
      logger.warn(`Could not read Frigate's statistics: ${error instanceof Error ? error.message : error}`);
    frigateDown = true;
    return 1;
  }
};
