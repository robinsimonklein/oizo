import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { siteTable, speciesTable, visitSpeciesTable, visitTable } from '../../server/database/schema';
import { useDrizzle } from '../../server/utils/drizzle';
import { eveningSummaryDraft, summaryDay, summaryTime } from '../../server/utils/evening-summary';
import { seedSpecies } from '../../server/utils/species';
import { sunDay } from '../../shared/utils/sun';
import { emptyDatabase } from '../helpers';

const MINUTE = 60 * 1000;
const PARIS = { quietStart: 22 * 60, quietEnd: 7 * 60, timezone: 'Europe/Paris' };
const db = () => useDrizzle();
const after = (date: Date, minutes: number) => new Date(date.getTime() + minutes * MINUTE);

const place = (latitude: number | null, longitude: number | null) =>
  db()
    .insert(siteTable)
    .values({ name: 'Mangeoire', type: 'feeder', latitude, longitude, createdAt: new Date() })
    .returning()
    .get().id;

const visit = (siteId: number, at: string, name?: string, birds = 1) => {
  const startedAt = new Date(at);
  const { id } = db().insert(visitTable).values({ siteId, startedAt, endedAt: startedAt }).returning().get();
  if (!name) return;
  const speciesId = db().select().from(speciesTable).where(eq(speciesTable.englishName, name)).get()!.id;
  db()
    .insert(visitSpeciesTable)
    .values({ visitId: id, speciesId, birds, detections: 1, score: 0.9, reviewed: false })
    .run();
};

beforeEach(() => {
  emptyDatabase();
  seedSpecies();
});

describe('time of the summary', () => {
  it('comes an hour after sunset', () => {
    const sunset = new Date('2026-12-20T15:55:00Z');
    expect(summaryTime(sunset, PARIS)).toEqual(after(sunset, 60));
  });

  it('goes out just before the quiet hours on a summer evening', () => {
    // 9:58 pm in Paris: an hour later is within the quiet hours.
    expect(summaryTime(new Date('2026-06-21T19:58:00Z'), PARIS)).toEqual(new Date('2026-06-21T19:58:00Z'));
    expect(summaryTime(new Date('2026-06-21T20:20:00Z'), PARIS)).toEqual(new Date('2026-06-21T19:58:00Z'));
  });

  it('waits when the quiet hours start long before sunset', () => {
    const sunset = new Date('2026-06-21T19:58:00Z');
    expect(summaryTime(sunset, { ...PARIS, quietStart: 18 * 60 })).toEqual(after(sunset, 60));
  });

  it('is due from then on, for three hours', () => {
    place(48.85, 2.35);
    const { sunset } = sunDay(new Date('2026-12-20T12:00:00Z'), 48.85, 2.35)!;
    expect(summaryDay(after(sunset, 59), PARIS)).toBeNull();
    expect(summaryDay(after(sunset, 61), PARIS)?.key).toBe('2026-12-20');
    expect(summaryDay(after(sunset, 239), PARIS)?.key).toBe('2026-12-20');
    expect(summaryDay(after(sunset, 241), PARIS)).toBeNull();
  });

  it('finds the evening of a site whose day ends on the next one for the server', () => {
    place(34.05, -118.24);
    const noon = new Date();
    noon.setFullYear(2026, 5, 21);
    noon.setHours(12, 0, 0, 0);
    const { sunset } = sunDay(noon, 34.05, -118.24)!;
    const due = summaryDay(after(sunset, 61), { quietStart: 0, quietEnd: 0, timezone: 'America/Los_Angeles' });
    expect(due?.key).toBe('2026-06-21');
  });

  it('comes at 8 pm without a placed site', () => {
    place(null, null);
    expect(summaryDay(new Date('2026-12-20T18:59:00Z'), PARIS)).toBeNull();
    expect(summaryDay(new Date('2026-12-20T19:00:00Z'), PARIS)).toEqual({
      key: '2026-12-20',
      from: new Date('2026-12-19T23:00:00Z'),
    });
  });
});

describe('summary', () => {
  const EVENING = new Date('2026-12-20T18:00:00Z');
  const told = (locale: 'fr' | 'en' = 'fr') => {
    const draft = eveningSummaryDraft(EVENING, PARIS);
    return draft && draft.render(locale, 'Europe/Paris');
  };

  it('says nothing of a day without visits', () => {
    const site = place(48.85, 2.35);
    visit(site, '2026-12-19T10:00:00Z', 'European robin');
    expect(told()).toBeNull();
  });

  it('sums up the day: what stands out, the counts and the busiest hour', () => {
    const site = place(48.85, 2.35);
    for (const name of ['European robin', 'Eurasian blue tit']) visit(site, '2026-12-10T10:00:00Z', name);
    visit(site, '2026-12-20T08:10:00Z', 'European robin');
    visit(site, '2026-12-20T08:40:00Z', 'European robin');
    visit(site, '2026-12-20T13:00:00Z', 'Eurasian blue tit');
    visit(site, '2026-12-20T14:00:00Z');
    expect(told()).toEqual({
      title: 'Espèce la plus vue : Rougegorge familier',
      body: 'Aujourd’hui : 4 visites, 2 espèces. Le plus de passage entre 9:00 et 10:00.',
    });
    expect(eveningSummaryDraft(EVENING, PARIS)).toMatchObject({ key: 'evening_summary:2026-12-20', url: '/' });
  });

  it('puts a new species first', () => {
    const site = place(48.85, 2.35);
    visit(site, '2026-12-20T08:10:00Z', 'European robin');
    expect(told()).toEqual({
      title: 'Première visite : Rougegorge familier',
      body: 'Aujourd’hui : 1 visite, 1 espèce.',
    });
  });
});
