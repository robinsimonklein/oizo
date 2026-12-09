import { defineHandler } from 'nitro/h3';
import type { ModelState } from '../../shared/utils/model';
import { modelState } from '../utils/model-download';

export default defineHandler(async (event): Promise<ModelState> => {
  await requireAdmin(event);
  return modelState(translatorFor(event));
});
