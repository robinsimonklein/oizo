import { defineTask } from 'nitro/task';
import { trackJob } from '../utils/jobs';
import { runNotifications } from '../utils/notifications';

export default defineTask({
  meta: { name: 'notify', description: 'Envoie les notifications' },
  run: async () => ({ result: await trackJob('notify', () => runNotifications()) }),
});
