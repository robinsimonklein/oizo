import { consola } from 'consola';
import { hasModel } from './classifier';
import { identifyPending } from './identification';
import { isJobRunning, trackJob } from './jobs';

/**
 * Wait after a bird left: Frigate writes its recordings by segments of about 10 s, moved to their place a few seconds
 * later, and a bird is better identified on its recording than on its snapshot.
 */
export const IDENTIFY_DELAY_MS = 15_000;

let timer: ReturnType<typeof setTimeout> | undefined;

/** Identifies the detections that wait, from the task or right after a bird left. Without a model, does nothing. */
export const runIdentification = () => trackJob('identify', () => (hasModel() ? identifyPending() : 0));

/**
 * Identifies a bird that just left without waiting for the task's next minute. Birds leaving one after the other are
 * identified together, after the last one; the task still passes meanwhile.
 */
export const identifySoon = () => {
  clearTimeout(timer);
  timer = setTimeout(() => {
    // The run in progress listed its detections before this one: it needs the next.
    if (isJobRunning('identify')) return identifySoon();
    runIdentification().catch(error => consola.withTag('identify').error(error));
  }, IDENTIFY_DELAY_MS);
  timer.unref?.();
};
