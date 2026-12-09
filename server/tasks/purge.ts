import { defineTask } from 'nitro/task';
import { purgeOldClips, purgeOldVisits } from '../utils/retention';

export default defineTask({
  meta: { name: 'purge', description: 'Deletes visits and videos beyond their retention' },
  run: () => ({ result: purgeOldVisits() + purgeOldClips() }),
});
