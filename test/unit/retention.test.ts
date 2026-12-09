import { beforeEach, describe, expect, it } from 'vitest';
import { settingTable } from '../../server/database/schema';
import { useDrizzle } from '../../server/utils/drizzle';
import { ingestDetection } from '../../server/utils/ingest';
import { purgeOldVisits } from '../../server/utils/retention';
import { resetSettingsCache, saveSettings } from '../../server/utils/settings';
import { at, detection, emptyDatabase, visits } from '../helpers';

const DAY = 24 * 3600;

beforeEach(() => {
  useDrizzle().delete(settingTable).run();
  resetSettingsCache();
  emptyDatabase();
  ingestDetection(detection('ancienne', 0, 10));
  ingestDetection(detection('recente', 9 * DAY, 9 * DAY + 10));
  ingestDetection(detection('en-cours', 0, null, { frigateId: 'en-cours', camera: 'nichoir' }));
});

describe('rétention', () => {
  it('garde tout par défaut', () => {
    expect(purgeOldVisits(at(10 * DAY).getTime())).toBe(0);
  });

  it('supprime les visites terminées au-delà de la durée réglée', async () => {
    saveSettings({ retentionDays: 7 });

    expect(purgeOldVisits(at(10 * DAY).getTime())).toBe(1);
    expect((await visits()).flatMap(visit => visit.detections)).toEqual(['en-cours', 'recente']);
  });
});
