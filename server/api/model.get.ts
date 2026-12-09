import { defineHandler } from 'nitro/h3';
import type { ModelState } from '../../shared/utils/model';
import { installedModelVersion, MODEL_SOURCE, modelDownload } from '../utils/model-download';

export default defineHandler(async (event): Promise<ModelState> => {
  await requireAdmin(event);
  const installed = installedModelVersion();
  return {
    installed,
    available: { version: MODEL_SOURCE.version, size: MODEL_SOURCE.size },
    upToDate: installed === MODEL_SOURCE.version,
    download: modelDownload(translatorFor(event)),
  };
});
