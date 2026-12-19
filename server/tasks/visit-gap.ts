import { defineTask } from 'nitro/task';
import { updateVisitGaps } from '../utils/visit-gap';

export default defineTask({
  meta: { name: 'visit-gap', description: 'Computes again the automatic gap between two visits of each site' },
  run: () => ({ result: updateVisitGaps() }),
});
