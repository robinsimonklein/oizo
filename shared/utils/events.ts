import { z } from 'zod';

/**
 * What the events stream (`/api/events`) tells a browser: where visits changed, never what they hold. The browser
 * then asks the usual routes again, with its own rights.
 */
export const visitsEventSchema = z.object({
  type: z.literal('visits'),
  siteId: z.number(),
  /** The visits that changed. Empty when there are too many to list: every visit of the site may have changed. */
  visitIds: z.array(z.number()),
});

export type VisitsEvent = z.infer<typeof visitsEventSchema>;

/** Whether an event may concern a visit. */
export const concernsVisit = (event: VisitsEvent, visitId: number) =>
  !event.visitIds.length || event.visitIds.includes(visitId);
