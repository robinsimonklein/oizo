import { defineTask } from 'nitro/task';

export default defineTask({
  meta: { name: 'weather-stations', description: 'Fetches the readings of the local weather stations linked to sites' },
  run: async () => ({ result: await trackJob('weather-stations', () => refreshStations()) }),
});
