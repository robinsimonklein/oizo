import { describe, expect, it } from 'vitest';
import { formatPresence } from '../../shared/utils/format';
import {
  arrivals,
  maxBirds,
  maxTogether,
  periodStart,
  presence,
  speciesPerDay,
  speciesColors,
  speciesPerHour,
  stackedPerDay,
  stackedPerHour,
  topSpecies,
  visitsPerDay,
  visitsPerHour,
  weekHourGrid,
} from '../../shared/utils/stats';
import { plain } from '../helpers';

// Local hours (Europe/Paris).
const visit = (start: string, seconds: number | null = 60, speciesId: number | null = null, birds = 1) => {
  const startedAt = new Date(start);
  return {
    species: speciesId === null ? [] : [{ id: speciesId, birds }],
    startedAt: startedAt.toISOString(),
    endedAt: seconds === null ? null : new Date(startedAt.getTime() + seconds * 1000).toISOString(),
    birds,
  };
};

describe('périodes', () => {
  const now = new Date('2026-12-09T15:30:00');

  it('couvre 7 et 30 jours en comptant aujourd’hui', () => {
    expect(periodStart('week', now)).toEqual(new Date('2026-12-03T00:00:00'));
    expect(periodStart('month', now)).toEqual(new Date('2026-11-10T00:00:00'));
  });

  it.each([
    ['2026-12-09', '2026-12-01'],
    ['2027-01-15', '2026-12-01'],
    ['2027-02-28', '2026-12-01'],
    ['2027-03-01', '2027-03-01'],
    ['2027-08-31', '2027-06-01'],
    ['2027-11-30', '2027-09-01'],
  ])('le %s, la saison a commencé le %s', (today, start) => {
    expect(periodStart('season', new Date(`${today}T12:00:00`))).toEqual(new Date(`${start}T00:00:00`));
  });
});

describe('comptes', () => {
  const visits = [
    visit('2026-12-07T08:10:00', 60, 1),
    visit('2026-12-07T08:50:00', 120, 2),
    visit('2026-12-09T14:00:00', 600, 2),
    visit('2026-12-09T23:59:00', null, 1),
  ];

  it('garde les jours sans visite', () => {
    const days = visitsPerDay(visits, new Date('2026-12-07T00:00:00'), new Date('2026-12-09T23:59:30'));

    expect(days.map(day => day.value)).toEqual([2, 0, 2]);
  });

  it('range par heure locale', () => {
    const hours = visitsPerHour(visits);

    expect(hours[8]).toBe(2);
    expect(hours[14]).toBe(1);
    expect(hours[23]).toBe(1);
  });

  it('commence la semaine le lundi', () => {
    // 7 December 2026 is a Monday.
    const grid = weekHourGrid(visits);

    expect(grid[0]![8]).toBe(2);
    expect(grid[2]![14]).toBe(1);
  });

  it('ne compte pas de présence pour une visite en cours', () => {
    expect(presence(visits)).toBe(780_000);
  });

  it('classe par visites puis par présence', () => {
    const species = [
      { id: 1, name: 'Pie bavarde', firstSeenAt: '' },
      { id: 2, name: 'Geai des chênes', firstSeenAt: '' },
      { id: 3, name: 'Merle noir', firstSeenAt: '' },
    ];

    expect(topSpecies({ species, visits }).map(item => item.name)).toEqual(['Geai des chênes', 'Pie bavarde']);
  });

  it.each([
    [40_000, '40 s'],
    [720_000, '12 min'],
    [11_100_000, '3 h 5 min'],
  ])('écrit %s ms « %s »', (value, label) => {
    expect(plain(formatPresence('fr', value))).toBe(label);
  });
});

describe('espèces', () => {
  const visits = [
    visit('2026-12-07T08:10:00', 60, 1, 2),
    visit('2026-12-07T08:40:00', 60, 2),
    visit('2026-12-08T14:00:00', 60, 1, 5),
    visit('2026-12-08T15:00:00', 60, null, 7),
    visit('2026-12-09T09:00:00', 60, 3),
  ];

  it('compte les espèces différentes par jour', () => {
    const days = speciesPerDay(visits, new Date('2026-12-06T00:00:00'), new Date('2026-12-09T18:00:00'));
    expect(days.map(day => day.value)).toEqual([0, 2, 1, 1]);
  });

  it('répartit chaque espèce par heure', () => {
    const [pie, geai] = speciesPerHour(visits, [1, 2]);
    expect(pie![8]).toBe(1);
    expect(pie![14]).toBe(1);
    expect(geai![8]).toBe(1);
  });

  it('liste les arrivées, en signalant les espèces jamais vues', () => {
    const species = [
      { id: 1, name: 'Pie bavarde', firstSeenAt: '2026-03-01T10:00:00.000Z' },
      { id: 2, name: 'Geai des chênes', firstSeenAt: new Date('2026-12-07T08:40:00').toISOString() },
      { id: 3, name: 'Merle noir', firstSeenAt: new Date('2026-12-09T09:00:00').toISOString() },
    ];

    expect(arrivals({ species, visits }).map(item => [item.name, item.new])).toEqual([
      ['Merle noir', true],
      ['Geai des chênes', true],
      ['Pie bavarde', false],
    ]);
  });

  it('empile les visites par espèce colorée, les autres en gris', () => {
    const colored = speciesColors([1]);
    const days = stackedPerDay(visits, new Date('2026-12-07T00:00:00'), colored, new Date('2026-12-09T18:00:00'));
    expect(days.map(({ row }) => [row.s1 ?? 0, row.other ?? 0])).toEqual([
      [1, 1],
      [1, 1],
      [0, 1],
    ]);
    expect(stackedPerHour(visits, colored)[8]).toEqual({ hour: 8, s1: 1, other: 1 });
  });

  it('donne une couleur différente aux premières espèces seulement', () => {
    const colors = speciesColors([5, 4, 3, 2, 1, 0, 9]);
    expect(new Set(colors.values()).size).toBe(6);
    expect(colors.has(9)).toBe(false);
  });

  it('retient l’effectif maximal, en tout et par espèce', () => {
    const { overall, bySpecies } = maxBirds(visits);
    expect(overall).toBe(7);
    expect(bySpecies.get(1)).toBe(5);
    expect(bySpecies.get(2)).toBe(1);
  });

  it('additionne les espèces présentes en même temps sur un site', () => {
    const together = [
      { ...visit('2026-12-07T08:00:00', 120, 1, 3), siteId: 1 },
      { ...visit('2026-12-07T08:01:00', 120, 2, 2), siteId: 1 },
      // Right after: no longer together.
      { ...visit('2026-12-07T08:03:00', 60, 3, 1), siteId: 1 },
      // Another site does not add up.
      { ...visit('2026-12-07T08:01:00', 60, 3, 4), siteId: 2 },
    ];
    expect(maxBirds(together).overall).toBe(5);
    expect(maxTogether([{ ...visit('2026-12-07T08:00:00', null, 1, 2), siteId: 1 }])).toBe(2);
  });
});
