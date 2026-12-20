import { defineHandler } from 'nitro/h3';
import type { JobsState } from '../../shared/utils/job';
import { identificationQueue } from '../utils/identification';
import { jobStatuses } from '../utils/jobs';

/** What the application does by itself, and how it went, for the "System" screen. */
export default defineHandler(async (event): Promise<JobsState> => {
  await requireAdmin(event);
  return { jobs: jobStatuses(), queue: identificationQueue() };
});
