import { z } from 'zod';

// What the events stream (`/api/events`) tells a browser: where something changed, never what it holds. The browser
// then asks the usual routes again, with its own rights.

export const visitsEventSchema = z.object({
  type: z.literal('visits'),
  siteId: z.number(),
  /** The visits that changed. Empty when any visit of the site may have: too many to list, or a change by hand. */
  visitIds: z.array(z.number()),
});

/** The detection listener's state changed (`BrokerStatus`). */
export const statusEventSchema = z.object({ type: z.literal('status') });

/** A model's download started, went on or ended (`ModelState`). */
export const modelEventSchema = z.object({ type: z.literal('model') });

/** A camera went silent or came back, its view got obstructed or clear again, or the list of cameras changed (`GET /api/cameras`). */
export const camerasEventSchema = z.object({ type: z.literal('cameras') });

/** A job started or ended (`JobsState`). */
export const jobsEventSchema = z.object({ type: z.literal('jobs') });

/** The rights of the account that listens changed: only its own tabs are told. */
export const accountEventSchema = z.object({ type: z.literal('account') });

export const appEventSchema = z.discriminatedUnion('type', [
  visitsEventSchema,
  statusEventSchema,
  modelEventSchema,
  camerasEventSchema,
  jobsEventSchema,
  accountEventSchema,
]);

export type VisitsEvent = z.infer<typeof visitsEventSchema>;
export type AppEvent = z.infer<typeof appEventSchema>;

/** Whether an event may concern a visit. */
export const concernsVisit = (event: VisitsEvent, visitId: number) =>
  !event.visitIds.length || event.visitIds.includes(visitId);
