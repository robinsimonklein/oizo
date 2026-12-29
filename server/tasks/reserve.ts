import { defineTask } from 'nitro/task';

export default defineTask({
  meta: { name: 'reserve', description: "Reads what is left in the feeders' seed reserves" },
  run: async () => ({ result: await trackJob('reserve', () => watchReserves()) }),
});
