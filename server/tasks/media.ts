import { defineTask } from 'nitro/task';
import { trackJob } from '../utils/jobs';
import { copyDetectionImages, copyVisitClips, fillClipRecordings } from '../utils/media-copy';
import { scoreCopiedPhotos } from '../utils/photo-score';
import { takeMissingPhotos } from '../utils/recording-photo';
import { getSettings } from '../utils/settings';
import { measureVideoShifts } from '../utils/video-shift';

const copyMedia = async () => {
  // Crops copied before they were scored: already here, Frigate is not needed.
  const scored = await scoreCopiedPhotos();
  const { frigateUrl } = getSettings();
  if (!frigateUrl) return scored;
  return (
    scored +
    (await takeMissingPhotos(frigateUrl)) +
    (await copyDetectionImages(frigateUrl)) +
    (await copyVisitClips(frigateUrl)) +
    (await fillClipRecordings(frigateUrl)) +
    (await measureVideoShifts())
  );
};

export default defineTask({
  meta: { name: 'media', description: 'Copies Frigate images and videos into the application, and scores the crops' },
  // A video can last more than a minute: a run does not start while the previous one is still running (`trackJob`).
  run: async () => ({ result: await trackJob('media', copyMedia) }),
});
