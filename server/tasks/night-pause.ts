import { defineTask } from 'nitro/task';
import { applyNightPause } from '../utils/night-pause';

export default defineTask({
  meta: { name: 'night-pause', description: "Turns Frigate's detection off at night and back on in the morning" },
  run: async () => ({ result: await applyNightPause() }),
});
