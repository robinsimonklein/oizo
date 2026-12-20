import { defineTask } from 'nitro/task';
import { runIdentification } from '../utils/identify-soon';

export default defineTask({
  meta: { name: 'identify', description: 'Identifies the detected birds' },
  run: async () => ({ result: await runIdentification() }),
});
