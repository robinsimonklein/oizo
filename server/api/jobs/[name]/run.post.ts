import { consola } from 'consola';
import { defineHandler, getValidatedRouterParams, readValidatedBody } from 'nitro/h3';
import { runTask } from 'nitro/task';
import { z } from 'zod';
import { RUNNABLE_JOBS } from '../../../../shared/utils/job';
import { backfillDetections } from '../../../utils/backfill';
import { jobNeeds } from '../../../utils/job-needs';
import { isJobFailing, isJobRunning, trackJob } from '../../../utils/jobs';
import { giveAnotherTry, pendingRetries } from '../../../utils/retries';

const paramsSchema = z.object({ name: z.enum(RUNNABLE_JOBS) });
/** `retry`: asked because the last run failed, or gave something up. */
const bodySchema = z.object({ retry: z.boolean() });

/**
 * Starts a job without waiting for its turn. Answers at once, as a job can last minutes: how it goes is in the list of
 * the jobs, which the events stream says to read again.
 *
 * What the page showed may be out of date: nothing is started when the job is already running, no longer has anything
 * to do, or went well since the failure it is asked to try again. `started` says so. A job started looks for its work
 * again: nothing of a past run is replayed.
 */
export default defineHandler(async event => {
  await requireAdmin(event);
  const { name } = await getValidatedRouterParams(event, paramsSchema);

  const { retry } = await readValidatedBody(event, bodySchema);
  const outdated = retry && !isJobFailing(name) && !pendingRetries(name).abandoned;
  if (isJobRunning(name) || jobNeeds()[name] || outdated) return { started: false };
  // What failed does not wait for its time either.
  giveAnotherTry(name);

  const { frigateUrl } = getSettings();
  const run =
    name === 'backfill'
      ? // Not a task: it follows the connection to the broker.
        frigateUrl && trackJob('backfill', () => backfillDetections(frigateUrl))
      : runTask(name);
  // Its failure is kept with the job.
  Promise.resolve(run).catch(error => consola.withTag('jobs').warn(`${name}: ${errorMessage(error)}`));
  return { started: true };
});
