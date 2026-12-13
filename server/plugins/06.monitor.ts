import { consola } from 'consola';
import { definePlugin } from 'nitro';
import { sampleDevices } from '../utils/monitor';

// A first reading at start-up, so that the "System" screen does not wait for the task's first minute.
export default definePlugin(() => {
  if (import.meta.prerender) return;
  sampleDevices().catch(error => consola.withTag('monitor').error(error));
});
