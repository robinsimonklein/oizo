import { defineTask } from 'nitro/task';

export default defineTask({
  meta: { name: 'inaturalist', description: 'Forgets the observations deleted on iNaturalist' },
  run: async () => ({ result: await forgetDeletedObservations() }),
});
