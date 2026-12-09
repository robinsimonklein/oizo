import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { detectionTable, speciesTable, visitTable } from '../../server/database/schema';
import { useDrizzle } from '../../server/utils/drizzle';
import { ingestDetection } from '../../server/utils/ingest';
import { seedSpecies } from '../../server/utils/species';
import { translator } from '../../server/utils/i18n';
import { bestImage } from '../../server/utils/summary';
import { at, detection, emptyDatabase, plain } from '../helpers';
import { dayWindow, summarizeDay, summaryDays, tellDay } from '../../shared/utils/summary';
import type { Locale } from '../../shared/utils/locale';

// Uplengen: on 9 December 2026, sun from 8:35 to 16:10 (Paris time).
const POSITION = { latitude: 53.3053, longitude: 7.7365 };
const species = (id: number, name: string, firstSeenAt: string) => ({ id, name, firstSeenAt, coverId: null });
const tell = (summary: ReturnType<typeof summarizeDay>, locale: Locale = 'fr') =>
  plain(tellDay(summary, locale, translator(locale)));
const visit = (start: string, speciesId: number | null, birds = 1) => ({
  siteId: 1,
  speciesId,
  startedAt: new Date(start).toISOString(),
  endedAt: null,
  birds,
});

describe('fenêtre de la journée', () => {
  it('va du lever au coucher du soleil quand le site a une position', () => {
    const { from, to, sun } = dayWindow(new Date('2026-12-09T12:00:00'), POSITION);
    expect(sun).toBe(true);
    expect([from.getHours(), to.getHours()]).toEqual([8, 16]);
  });

  it('retombe sur minuit à minuit sans position', () => {
    const { from, to, sun } = dayWindow(new Date('2026-12-09T12:00:00'), { latitude: null, longitude: null });
    expect(sun).toBe(false);
    expect(from).toEqual(new Date('2026-12-09T00:00:00'));
    expect(to).toEqual(new Date('2026-12-10T00:00:00'));
  });

  it('prend la veille tant que le soleil n’est pas levé', () => {
    const { window } = summaryDays(new Date('2026-12-09T06:00:00'), POSITION);
    expect(window.from.getDate()).toBe(8);
  });
});

describe('résumé', () => {
  const now = new Date('2026-12-09T17:00:00');
  const days = summaryDays(now, POSITION);
  const mesange = species(1, 'Mésange bleue', '2026-12-01T10:00:00');
  const pinson = species(2, 'Pinson des arbres', '2026-12-09T09:10:00');

  it('raconte une journée sans visite', () => {
    const summary = summarizeDay({ species: [], visits: [], weather: [] }, days, now);
    expect(summary.visits).toBe(0);
    expect(tell(summary)).toBe('Aucune visite pour le moment.');
    expect(tell(summary, 'en')).toBe('No visits yet.');
  });

  it('donne le compte, la comparaison, le pic et l’espèce marquante', () => {
    const visits = [
      visit('2026-12-08T09:30:00', 1),
      visit('2026-12-08T10:30:00', 1),
      visit('2026-12-09T09:10:00', 2),
      visit('2026-12-09T09:20:00', 1),
      visit('2026-12-09T09:40:00', 1),
      visit('2026-12-09T11:00:00', 1),
      // Outside the day: before sunrise.
      visit('2026-12-09T07:00:00', 1),
    ];
    const summary = summarizeDay({ species: [mesange, pinson], visits, weather: [] }, days, now);
    expect(summary.visits).toBe(4);
    expect(summary.species).toBe(2);
    expect(summary.previousVisits).toBe(2);
    expect(summary.peak).toEqual({ hour: 9, visits: 3 });
    expect(summary.highlight).toEqual({ kind: 'new', species: [{ id: 2, name: 'Pinson des arbres' }] });
    expect(tell(summary)).toBe(
      '4 visites de 2 espèces, 2 de plus que la veille. Le pic d’activité : entre 9 h et 10 h (3 visites). Première fois sur ce site : Pinson des arbres.',
    );
    expect(tell(summary, 'en')).toBe(
      '4 visits by 2 species, 2 more than the day before. Peak activity: between 9:00 and 10:00 (3 visits). First time at this site: Pinson des arbres.',
    );
  });

  it('retient un groupe, sinon l’espèce la plus vue', () => {
    const visits = [visit('2026-12-09T09:00:00', 1, 3), visit('2026-12-09T10:00:00', 1)];
    expect(summarizeDay({ species: [mesange], visits, weather: [] }, days, now).highlight).toEqual({
      kind: 'group',
      speciesId: 1,
      name: 'Mésange bleue',
      birds: 3,
    });
    expect(
      summarizeDay({ species: [mesange], visits: visits.map(v => ({ ...v, birds: 1 })), weather: [] }, days, now)
        .highlight,
    ).toEqual({
      kind: 'top',
      speciesId: 1,
      name: 'Mésange bleue',
      visits: 2,
    });
  });

  it('décrit la météo de la journée', () => {
    const hour = (at: string, temperature: number, precipitation: number) => ({
      siteId: 1,
      time: new Date(at).toISOString(),
      temperature,
      precipitation,
      snowfall: 0,
    });
    const weather = [hour('2026-12-09T09:00:00', 2.4, 0), hour('2026-12-09T12:00:00', 6.6, 0.8)];
    const summary = summarizeDay({ species: [mesange], visits: [visit('2026-12-09T09:00:00', 1)], weather }, days, now);
    expect(summary.weather).toEqual({ min: 2, max: 7, precipitation: 'rain', rainfall: 0.8 });
    expect(tell(summary)).toContain('Temps : pluie (0,8 mm), de 2 à 7 °C.');
    expect(tell(summary, 'en')).toContain('Weather: rain (0.8 mm), from 2 to 7°C.');
  });

  it('ne compte que le temps écoulé d’une journée en cours', () => {
    const noon = new Date('2026-12-09T12:00:00');
    const visits = [
      visit('2026-12-08T09:00:00', 1),
      // Yesterday after 12:00: does not count in the comparison.
      visit('2026-12-08T14:00:00', 1),
      visit('2026-12-09T09:00:00', 1),
    ];
    const summary = summarizeDay({ species: [mesange], visits, weather: [] }, summaryDays(noon, POSITION), noon);
    expect(summary.visits).toBe(1);
    expect(summary.previousVisits).toBe(1);
    expect(tell(summary)).toContain('autant que la veille');
  });
});

describe('plus belle image', () => {
  beforeEach(() => {
    emptyDatabase();
    seedSpecies();
  });

  const add = (id: string, from: number, speciesScore: number) => {
    ingestDetection(detection(id, from, from + 10));
    const db = useDrizzle();
    const speciesId = db.select().from(speciesTable).limit(1).get()!.id;
    db.update(detectionTable)
      .set({ speciesId, speciesScore, identifiedAt: new Date() })
      .where(eq(detectionTable.id, id))
      .run();
    const { visitId } = db.select().from(detectionTable).where(eq(detectionTable.id, id)).get()!;
    db.update(visitTable).set({ speciesId, speciesScore }).where(eq(visitTable.id, visitId!)).run();
  };

  it('prend l’oiseau le mieux reconnu de la période, un favori d’abord', () => {
    add('a', 0, 0.8);
    add('b', 600, 0.95);
    expect(bestImage(at(-60), at(3600))?.detectionId).toBe('b');
    expect(bestImage(at(-60), at(300))?.detectionId).toBe('a');
    expect(bestImage(at(7200), at(9000))).toBeNull();

    const visit = useDrizzle().select().from(detectionTable).where(eq(detectionTable.id, 'a')).get()!.visitId!;
    useDrizzle().update(visitTable).set({ favoriteAt: new Date() }).where(eq(visitTable.id, visit)).run();
    expect(bestImage(at(-60), at(3600))?.detectionId).toBe('a');
  });
});
