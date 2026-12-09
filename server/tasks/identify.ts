import { defineTask } from 'nitro/task';
import { hasModel } from '../utils/classifier';
import { identifyPending } from '../utils/identification';

export default defineTask({
  meta: { name: 'identify', description: 'Identifies the detected birds' },
  // Without a model, the application works without identification.
  run: async () => ({ result: hasModel() ? await identifyPending() : 0 }),
});
