import { defineTask } from 'nitro/task';
import { watchCameraViews } from '../utils/camera-view';
import { trackJob } from '../utils/jobs';

export default defineTask({
  meta: { name: 'camera-view', description: "Looks for condensation, snow or dirt in front of the cameras' lenses" },
  run: async () => ({ result: await trackJob('camera-view', () => watchCameraViews()) }),
});
