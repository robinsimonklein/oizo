import { defineTask } from 'nitro/task';

export default defineTask({
  meta: { name: 'identify', description: 'Identifies the detected birds' },
  run: async () => ({ result: await runIdentification() }),
});
