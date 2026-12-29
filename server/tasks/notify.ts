import { defineTask } from 'nitro/task';

export default defineTask({
  meta: { name: 'notify', description: 'Sends the notifications' },
  run: async () => ({ result: await trackJob('notify', () => runNotifications()) }),
});
