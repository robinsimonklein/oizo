import { defineTask } from 'nitro/task';
import { trackJob } from '../utils/jobs';
import { refreshWeather } from '../utils/weather';

export default defineTask({
  meta: { name: 'weather', description: 'Updates the weather of placed sites' },
  run: async () => ({ result: await trackJob('weather', refreshWeather) }),
});
