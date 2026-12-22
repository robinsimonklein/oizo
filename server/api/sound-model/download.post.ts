import { defineHandler } from 'nitro/h3';
import { startSoundModelDownload } from '../../utils/sound-model';

/** Downloads the published sound model, or its new version. */
export default defineHandler(async event => {
  await requireAdmin(event);
  startSoundModelDownload();
  return { ok: true };
});
