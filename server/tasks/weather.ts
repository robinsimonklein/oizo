import { defineTask } from 'nitro/task';
import { refreshNormals } from '../utils/climate-normal';
import { trackJob } from '../utils/jobs';
import { refreshWeather } from '../utils/weather';

export default defineTask({
  meta: { name: 'weather', description: 'Updates the weather of placed sites, and fetches their seasonal normals' },
  run: async () => ({
    result: await trackJob('weather', async () => {
      const hours = await refreshWeather();
      // Only sites without normals yet: a single request each, ever.
      await refreshNormals();
      return hours;
    }),
  }),
});
