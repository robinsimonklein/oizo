import { defineTask } from 'nitro/task';

export default defineTask({
  meta: { name: 'camera-view', description: "Looks for condensation, snow or dirt in front of the cameras' lenses" },
  run: async () => ({ result: await trackJob('camera-view', () => watchCameraViews()) }),
});
