import { defineTask } from 'nitro/task';

export default defineTask({
  meta: { name: 'purge', description: 'Deletes visits, videos and device measures beyond their retention' },
  run: async () => ({
    result: await trackJob('purge', () => purgeOldVisits() + purgeOldClips() + purgeMetrics()),
  }),
});
