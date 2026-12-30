import { defineTask } from 'nitro/task';

export default defineTask({
  meta: {
    name: 'inaturalist-reactions',
    description: 'Notifies what iNaturalist’s community says of the observations',
  },
  run: async () => ({ result: await watchInaturalistReactions() }),
});
