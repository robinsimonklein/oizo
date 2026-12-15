import { defineTask } from 'nitro/task';
import { copyDetectionImages, copyVisitClips, fillClipRecordings } from '../utils/media-copy';
import { scoreCopiedPhotos } from '../utils/photo-score';
import { getSettings } from '../utils/settings';

// A video can last more than a minute: a run does not start while the previous one is still running.
let running = false;

export default defineTask({
  meta: { name: 'media', description: 'Copies Frigate images and videos into the application, and scores the crops' },
  run: async () => {
    if (running) return { result: 0 };

    running = true;
    try {
      // Crops copied before they were scored: already here, Frigate is not needed.
      const scored = await scoreCopiedPhotos();
      const { frigateUrl } = getSettings();
      if (!frigateUrl) return { result: scored };
      return {
        result:
          scored +
          (await copyDetectionImages(frigateUrl)) +
          (await copyVisitClips(frigateUrl)) +
          (await fillClipRecordings(frigateUrl)),
      };
    } finally {
      running = false;
    }
  },
});
