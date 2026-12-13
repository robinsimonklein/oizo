// Grouping of detections into visits, as the administration sees it (`server/utils/grouping.ts` does the grouping).

/** A bird of the species that left last may come back after this many gaps without opening a new visit. */
export const SAME_SPECIES_FACTOR = 2;

/** A site's automatic gap and the one its visits follow, in seconds. */
export type VisitGap = {
  siteId: number;
  name: string;
  /** Empty: too few detections, or no clear valley between short and long absences. */
  automaticSeconds: number | null;
  computedAt: string | Date | null;
  usedSeconds: number;
};

/** One set of detections that a regrouping would arrange differently. */
export type RegroupChange = {
  startedAt: string | Date;
  endedAt: string | Date;
  /** The visits as they are now (`null`: detections in no visit yet). */
  before: (number | null)[];
  /** How many visits the same detections would make. */
  after: number;
};

/** What regrouping a site's history would change. */
export type RegroupSite = {
  siteId: number;
  name: string;
  gapSeconds: number;
  /** Visits not locked by hand, now and after regrouping. */
  visits: number;
  regrouped: number;
  unchanged: number;
  /** Visits locked by hand, left as they are. */
  locked: number;
  changes: RegroupChange[];
};
