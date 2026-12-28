import { defineHandler } from 'nitro/h3';
import type { JobsState } from '../../shared/utils/job';
import { identificationQueue } from '../utils/identification';
import { jobNeeds } from '../utils/job-needs';
import { jobStatuses } from '../utils/jobs';
import { pendingRetries } from '../utils/retries';

/** What the application does by itself, and how it went, for the "System" screen. */
export default defineHandler(async (event): Promise<JobsState> => {
  await requireAdmin(event);
  const needs = jobNeeds();
  return {
    jobs: jobStatuses(translatorFor(event)).map(job => ({
      ...job,
      needs: needs[job.name] ?? null,
      ...pendingRetries(job.name),
    })),
    queue: identificationQueue(),
  };
});
