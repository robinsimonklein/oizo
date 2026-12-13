import { defineTask } from 'nitro/task';
import { purgeSamples } from '../utils/devices';
import { purgeOldClips, purgeOldVisits } from '../utils/retention';

export default defineTask({
  meta: { name: 'purge', description: 'Deletes visits, videos and device samples beyond their retention' },
  run: () => ({ result: purgeOldVisits() + purgeOldClips() + purgeSamples() }),
});
