import { defineTask } from 'nitro/task';
import { trackJob } from '../utils/jobs';
import { sampleDevices } from '../utils/monitor';

export default defineTask({
  meta: { name: 'monitor', description: "Reads the state of the application's server and of Frigate's" },
  run: async () => ({ result: await trackJob('monitor', () => sampleDevices()) }),
});
