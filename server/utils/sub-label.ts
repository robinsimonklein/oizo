import { consola } from 'consola';
import { frigateEndpoint } from './frigate';

const logger = consola.withTag('sub-label');

/** Writes the species as a sub-label, visible in Frigate's interface. A failure has no consequence for the app. */
export const writeSubLabel = async (frigateUrl: string, detectionId: string, name: string, score: number) => {
  try {
    const response = await fetch(
      frigateEndpoint(frigateUrl, `api/events/${encodeURIComponent(detectionId)}/sub_label`),
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ subLabel: name, subLabelScore: Math.round(score * 100) / 100 }),
        signal: AbortSignal.timeout(10_000),
      },
    );
    if (!response.ok) logger.warn(`Refused by Frigate (${response.status})`);
  } catch (error) {
    logger.warn(`Not written: ${error instanceof Error ? error.message : error}`);
  }
};
