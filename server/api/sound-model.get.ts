import { defineHandler } from 'nitro/h3';
import type { SoundModelState } from '../../shared/utils/sound-model';
import { soundModelState } from '../utils/sound-model';

export default defineHandler(async (event): Promise<SoundModelState> => {
  await requireAdmin(event);
  return soundModelState(translatorFor(event));
});
