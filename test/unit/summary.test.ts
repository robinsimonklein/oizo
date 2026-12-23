import { describe, expect, it } from 'vitest';
import { translator } from '../../server/utils/i18n';
import { plain } from '../helpers';
import {
  dayHeadline,
  dayHours,
  daySpecies,
  dayWindow,
  highlightOf,
  summarizeDay,
  summaryDays,
} from '../../shared/utils/summary';
import type { Locale } from '../../shared/utils/locale';

// Uplengen: on 9 December 2026, sun from 8:35 to 16:10 (Paris time), light from about 7:50 to 16:55.
const POSITION = { latitude: 53.3053, longitude: 7.7365 };
const species = (id: number, name: string, firstSeenAt: string) => ({ id, name, firstSeenAt, coverId: null });
const headline = (summary: ReturnType<typeof summarizeDay>, locale: Locale = 'fr') =>
  plain(dayHeadline(summary, translator(locale)));
const visit = (start: string, speciesId: number | null, birds = 1) => ({
  siteId: 1,
  species: speciesId === null ? [] : [{ id: speciesId, birds }],
  startedAt: new Date(start).toISOString(),
  endedAt: null,
  birds,
});

describe('fenêtre de la journée', () => {
  it('va de l’aube au crépuscule quand le site a une position', () => {
    const { from, to, sun, sunrise, sunset } = dayWindow(new Date('2026-12-09T12:00:00'), POSITION);
    expect(sun).toBe(true);
    expect([from.getHours(), to.getHours()]).toEqual([7, 16]);
    expect([sunrise!.getHours(), sunset!.getHours()]).toEqual([8, 16]);
    expect(from < sunrise! && sunset! < to).toBe(true);
  });

  it('retombe sur minuit à minuit sans position', () => {
    const { from, to, sun } = dayWindow(new Date('2026-12-09T12:00:00'), { latitude: null, longitude: null });
    expect(sun).toBe(false);
    expect(from).toEqual(new Date('2026-12-09T00:00:00'));
    expect(to).toEqual(new Date('2026-12-10T00:00:00'));
  });

  it('prend la veille jusqu’à l’aube', () => {
    const { window } = summaryDays(new Date('2026-12-09T06:00:00'), POSITION);
    expect(window.from.getDate()).toBe(8);
  });
});

describe('résumé', () => {
  const now = new Date('2026-12-09T17:00:00');
  const days = summaryDays(now, POSITION);
  const mesange = species(1, 'Mésange bleue', '2026-12-01T10:00:00');
  const pinson = species(2, 'Pinson des arbres', '2026-12-09T09:10:00');

  it('titre une journée sans visite', () => {
    const summary = summarizeDay({ species: [], visits: [], weather: [] }, days, now);
    expect(summary.visits).toBe(0);
    expect(headline(summary)).toBe('Aucune visite pour le moment.');
    expect(headline(summary, 'en')).toBe('No visits yet.');
  });

  it('donne le compte, la comparaison, le pic et l’espèce marquante', () => {
    const visits = [
      visit('2026-12-08T09:30:00', 1),
      visit('2026-12-08T10:30:00', 1),
      visit('2026-12-09T09:10:00', 2),
      visit('2026-12-09T09:20:00', 1),
      visit('2026-12-09T09:40:00', 1),
      visit('2026-12-09T11:00:00', 1),
      // Outside the day: before dawn.
      visit('2026-12-09T07:00:00', 1),
    ];
    const summary = summarizeDay({ species: [mesange, pinson], visits, weather: [] }, days, now);
    expect(summary.visits).toBe(4);
    expect(summary.species).toBe(2);
    expect(summary.previousVisits).toBe(2);
    expect(summary.peak).toEqual({ hour: 9, visits: 3 });
    expect(summary.highlight).toEqual({ kind: 'new', species: [{ id: 2, name: 'Pinson des arbres' }] });
    expect(headline(summary)).toBe('Première visite : Pinson des arbres');
    expect(headline(summary, 'en')).toBe('First visit: Pinson des arbres');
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
      summarizeDay(
        {
          species: [mesange],
          visits: visits.map(v => ({ ...v, birds: 1, species: [{ id: 1, birds: 1 }] })),
          weather: [],
        },
        days,
        now,
      ).highlight,
    ).toEqual({
      kind: 'top',
      speciesId: 1,
      name: 'Mésange bleue',
      visits: 2,
    });
  });

  it('retient la météo de la journée', () => {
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
  });
});

describe('titre, heures et espèces', () => {
  const now = new Date('2026-12-09T17:00:00');
  const days = summaryDays(now, POSITION);
  const mesange = species(1, 'Mésange bleue', '2026-12-01T10:00:00');
  const pinson = species(2, 'Pinson des arbres', '2026-12-09T09:10:00');
  const sittelle = species(3, 'Sittelle torchepot', '2026-12-09T10:00:00');

  it('compte les nouvelles espèces quand il y en a plusieurs', () => {
    const visits = [visit('2026-12-09T09:10:00', 2), visit('2026-12-09T10:00:00', 3)];
    const summary = summarizeDay({ species: [pinson, sittelle], visits, weather: [] }, days, now);
    expect(headline(summary)).toBe('2 nouvelles espèces');
  });

  it('titre sur un groupe, sinon sur l’espèce la plus vue', () => {
    const group = [visit('2026-12-09T09:00:00', 1, 3)];
    expect(headline(summarizeDay({ species: [mesange], visits: group, weather: [] }, days, now))).toBe(
      'Plus grand groupe : Mésange bleue, 3 à la fois',
    );
    const alone = [visit('2026-12-09T09:00:00', 1)];
    expect(headline(summarizeDay({ species: [mesange], visits: alone, weather: [] }, days, now))).toBe(
      'Espèce la plus vue : Mésange bleue',
    );
  });

  it('titre une période comme une journée, les nouvelles espèces comptées depuis son début', () => {
    const visits = [visit('2026-12-03T09:00:00', 2), visit('2026-12-09T09:00:00', 1, 2)];
    const title = (from: string) =>
      plain(
        dayHeadline(
          { visits: visits.length, highlight: highlightOf([mesange, pinson], visits, new Date(from)) },
          translator('fr'),
        ),
      );
    expect(title('2026-12-03T00:00:00')).toBe('Première visite : Pinson des arbres');
    expect(title('2026-12-09T09:30:00')).toBe('Plus grand groupe : Mésange bleue, 2 à la fois');
  });

  it('range les visites dans les heures de la journée, par espèce principale', () => {
    const visits = [
      visit('2026-12-09T06:30:00', 1),
      visit('2026-12-09T09:10:00', 1),
      visit('2026-12-09T09:20:00', 1),
      visit('2026-12-09T09:40:00', 2),
      visit('2026-12-09T11:00:00', null),
    ];
    const hours = dayHours(visits, days.window, now);
    // Every clock hour the window touches: from 7:00 to 16:00.
    expect(hours.map(hour => hour.at.getHours())).toEqual([7, 8, 9, 10, 11, 12, 13, 14, 15, 16]);
    expect(hours[2]).toMatchObject({
      visits: 3,
      species: [
        { id: 1, visits: 2 },
        { id: 2, visits: 1 },
      ],
    });
    expect(hours[4]!.species).toEqual([{ id: null, visits: 1 }]);
    expect(hours.reduce((sum, hour) => sum + hour.visits, 0)).toBe(4);
  });

  it('liste les espèces du jour, la plus vue d’abord, et repère les nouvelles', () => {
    const visits = [
      visit('2026-12-08T09:00:00', 3),
      visit('2026-12-09T09:10:00', 2),
      visit('2026-12-09T09:20:00', 1),
      visit('2026-12-09T09:40:00', 1),
    ];
    expect(daySpecies({ species: [pinson, mesange, sittelle], visits }, days.window, now)).toEqual([
      { id: 1, name: 'Mésange bleue', coverId: null, visits: 2, isNew: false, rarity: null },
      { id: 2, name: 'Pinson des arbres', coverId: null, visits: 1, isNew: true, rarity: null },
    ]);
  });

  it('dit si une espèce du jour est rare dans le secteur ce jour-là, ou hors saison', () => {
    const visits = [visit('2026-12-09T09:10:00', 1), visit('2026-12-09T09:20:00', 2)];
    const totals = Array(12).fill(1000);
    // The blue tit common all year; the chaffinch common, but never seen around the site in winter.
    const sectors = [
      {
        siteId: 1,
        totals,
        species: { 1: Array(12).fill(50), 2: [0, 0, 50, 50, 50, 50, 50, 50, 50, 50, 0, 0] },
      },
    ];
    const rarity = new Map(
      daySpecies({ species: [pinson, mesange], visits, sectors }, days.window, now).map(item => [item.id, item.rarity]),
    );
    expect(rarity.get(1)).toEqual({ level: 'common', share: expect.closeTo(0.05), outOfSeason: false });
    expect(rarity.get(2)).toEqual({ level: 'rare', share: 0, outOfSeason: true });
  });
});
