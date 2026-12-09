import { defineHandler } from 'nitro/h3';
import { startModelDownload } from '../../utils/model-download';

export default defineHandler(async event => {
  await requireAdmin(event);
  startModelDownload();
  return { ok: true };
});
