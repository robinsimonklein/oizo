import { defineTask } from 'nitro/task';

export default defineTask({
  meta: { name: 'sound', description: 'Listens to the sound of finished visits with the sound model, when installed' },
  // A run lasts up to about a minute: the next one does not start while it is running (`trackJob`).
  run: async () => ({ result: await trackJob('sound', analyzePendingSounds) }),
});
