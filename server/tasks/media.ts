import { defineTask } from 'nitro/task';
import { copyDetectionImages, copyVisitClips } from '../utils/media-copy';
import { getSettings } from '../utils/settings';

// A video can last more than a minute: a run does not start while the previous one is still running.
let running = false;

export default defineTask({
  meta: { name: 'media', description: 'Copies Frigate images and videos into the application' },
  run: async () => {
    const { frigateUrl } = getSettings();
    if (!frigateUrl || running) return { result: 0 };

    running = true;
    try {
      return { result: (await copyDetectionImages(frigateUrl)) + (await copyVisitClips(frigateUrl)) };
    } finally {
      running = false;
    }
  },
});
