import { defineTask } from 'nitro/task';
import { purgeMetrics } from '../utils/devices';
import { purgeOldClips, purgeOldVisits } from '../utils/retention';

export default defineTask({
  meta: { name: 'purge', description: 'Deletes visits, videos and device measures beyond their retention' },
  run: () => ({ result: purgeOldVisits() + purgeOldClips() + purgeMetrics() }),
});
