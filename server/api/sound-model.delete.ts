import { defineHandler } from 'nitro/h3';
import { TranslatedError } from '../utils/i18n';
import { uninstallSoundModel } from '../utils/sound-model';

/** Uninstalls the sound model: the next visits' sound is no longer listened to. */
export default defineHandler(async event => {
  await requireAdmin(event);
  try {
    uninstallSoundModel();
  } catch (error) {
    if (error instanceof TranslatedError) throw httpError(event, 409, error.key);
    throw error;
  }
  return { ok: true };
});
