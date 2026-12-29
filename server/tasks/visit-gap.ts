import { defineTask } from 'nitro/task';

export default defineTask({
  meta: { name: 'visit-gap', description: 'Computes again the automatic gap between two visits of each site' },
  run: async () => ({ result: await trackJob('visit-gap', () => updateVisitGaps()) }),
});
