import { and, isNotNull } from 'drizzle-orm';
import type { JobName, JobNeed } from '../../shared/utils/job';
import { reserveTable, siteTable, weatherStationTable } from '../database/schema';
import { hasModel } from './classifier';
import { useDrizzle } from './drizzle';
import { getSettings } from './settings';
import { hasSoundModel } from './sound-model';

/** What each job lacks to have anything to do: a job that runs for nothing must not look like one that works. */
export const jobNeeds = (): Partial<Record<JobName, JobNeed>> => {
  const db = useDrizzle();
  const frigate = getSettings().frigateUrl ? undefined : 'frigate';
  const position = db
    .select({ id: siteTable.id })
    .from(siteTable)
    .where(and(isNotNull(siteTable.latitude), isNotNull(siteTable.longitude)))
    .limit(1)
    .get()
    ? undefined
    : 'position';
  return {
    identify: frigate ?? (hasModel() ? undefined : 'model'),
    media: frigate,
    sound: hasSoundModel() ? undefined : 'soundModel',
    backfill: frigate,
    weather: position,
    'weather-stations': db.select().from(weatherStationTable).limit(1).get() ? undefined : 'station',
    reserve: frigate ?? (db.select().from(reserveTable).limit(1).get() ? position : 'reserve'),
    'camera-view': frigate ?? position,
  };
};
