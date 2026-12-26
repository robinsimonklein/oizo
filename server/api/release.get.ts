import { defineHandler } from 'nitro/h3';
import { useRuntimeConfig } from 'nitro/runtime-config';
import type { ReleaseState } from '../../shared/utils/release';

/** Whether a newer version of the application is published, for the settings. */
export default defineHandler(async (event): Promise<ReleaseState> => {
  await requireAdmin(event);
  return releaseState(String(useRuntimeConfig().public?.version ?? ''));
});
