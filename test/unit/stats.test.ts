import { describe, expect, it } from 'vitest';
import { formatPresence } from '../../shared/utils/format';
import {
  hourRange,
  mainSpecies,
  maxBirds,
  maxTogether,
  periodBars,
  periodHours,
  newSince,
  periodStart,
  shownStart,
  comparisonWindow,
  compareSpecies,
  relativeChange,
  periodSun,
  presence,
  speciesPerHour,
  topSpecies,
  visitsPerDay,
  visitsPerHour,
  monthHourGrid,
} from '../../shared/utils/stats';
import { speciesColors, SPECIES_COLORS, assignColorSlots } from '../../shared/utils/species-color';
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

  it('couvre 7 jours en comptant aujourd’hui, et douze mois civils avec celui en cours', () => {
    expect(periodStart('week', now)).toEqual(new Date('2026-12-03T00:00:00'));
    expect(periodStart('year', now)).toEqual(new Date('2026-01-01T00:00:00'));
    expect(periodStart('year', new Date('2027-01-31T10:00:00'))).toEqual(new Date('2026-02-01T00:00:00'));
  });

  it('commence la saison à la première visite quand la mangeoire est plus récente', () => {
    const first = '2026-12-05T10:00:00';
    expect(shownStart('season', first, now)).toEqual(new Date('2026-12-05T00:00:00'));
    expect(shownStart('season', '2025-05-01T10:00:00', now)).toEqual(new Date('2026-12-01T00:00:00'));
    expect(shownStart('season', null, now)).toEqual(new Date('2026-12-01T00:00:00'));
    // A week always has its 7 days.
    expect(shownStart('week', first, now)).toEqual(new Date('2026-12-03T00:00:00'));
  });

  it('ne dit aucune espèce nouvelle la première semaine d’une mangeoire', () => {
    const from = new Date('2026-12-01T00:00:00');
    expect(newSince(from, '2026-12-05T10:00:00')).toEqual(new Date('2026-12-12T10:00:00'));
    expect(newSince(from, '2025-05-01T10:00:00')).toEqual(from);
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

describe('comparaisons', () => {
  const now = new Date('2026-12-21T15:30:00');
  const window = (from: string, to: string) => ({ from: new Date(from), to: new Date(to) });

  it.each([
    ['week', '2026-12-08T00:00:00', '2026-12-14T15:30:00'],
    ['season', '2025-12-01T00:00:00', '2025-12-21T15:30:00'],
    ['year', '2025-01-01T00:00:00', '2025-12-21T15:30:00'],
  ] as const)('%s comparée du %s au %s', (period, from, to) => {
    expect(comparisonWindow(period, '2024-05-01T10:00:00', now)).toEqual({ ...window(from, to), scale: 1 });
  });

  it('ne compare qu’aux jours où la mangeoire était là, ramenés à la même durée', () => {
    const { from, scale } = comparisonWindow('season', '2025-12-05T10:00:00', now)!;
    expect(from).toEqual(new Date('2025-12-05T00:00:00'));
    expect(scale).toBeCloseTo(20.65 / 16.65, 2);
    // Too few of them, or none.
    expect(comparisonWindow('season', '2025-12-12T10:00:00', now)).toBeNull();
    expect(comparisonWindow('season', '2026-12-12T10:00:00', now)).toBeNull();
    expect(comparisonWindow('season', null, now)).toBeNull();
  });

  it('dit ce qui a changé d’une période à l’autre', () => {
    const species = (id: number, visits: number) => ({ id, name: `#${id}`, visits });
    const current = [species(1, 20), species(2, 3), species(3, 10), species(4, 2), species(5, 11)];
    const previous = [species(1, 10), species(2, 1), species(3, 20), species(6, 4), species(5, 10)];
    const { gone, changes } = compareSpecies(current, previous);
    expect(gone.map(item => item.id)).toEqual([6]);
    // Species 2 grew threefold, but on too few visits; species 5 hardly changed; species 4 was not there before.
    expect([...changes]).toEqual([
      [1, 1],
      [3, -0.5],
    ]);
    // Over half the time, twice as many visits are no change.
    expect(compareSpecies(current, previous, 2).changes.has(1)).toBe(false);
  });

  it('ne donne pas d’écart sans rien avant', () => {
    expect(relativeChange(4, 0)).toBeNull();
    expect(relativeChange(3, 4)).toBe(-0.25);
  });
});

describe('heures et soleil', () => {
  it('garde les heures des oiseaux, avec une heure de marge', () => {
    const counts = Array.from({ length: 24 }, (_, hour) => (hour === 9 || hour === 14 ? 1 : 0));
    expect(hourRange(counts, null)).toEqual({ from: 8, to: 16 });
    // The night around sunrise and sunset is shown too.
    expect(hourRange(counts, { sunrise: 8.6, sunset: 16.9 })).toEqual({ from: 7, to: 18 });
    expect(
      hourRange(
        Array.from({ length: 24 }, () => 0),
        null,
      ),
    ).toEqual({ from: 0, to: 24 });
    expect(hourRange([1, ...Array.from({ length: 22 }, () => 0), 1], null)).toEqual({ from: 0, to: 24 });
  });

  it('élargit à un nombre d’heures minimal, sans sortir de la journée', () => {
    const at = (...hours: number[]) => Array.from({ length: 24 }, (_, hour) => (hours.includes(hour) ? 1 : 0));
    expect(hourRange(at(9), null, 12)).toEqual({ from: 4, to: 16 });
    expect(hourRange(at(1), null, 12)).toEqual({ from: 0, to: 12 });
    expect(hourRange(at(22), null, 12)).toEqual({ from: 12, to: 24 });
    expect(hourRange(at(7, 18), null, 12)).toEqual({ from: 6, to: 20 });
  });

  it('fait la moyenne du lever et du coucher sur la période', () => {
    const sun = periodSun(new Date('2026-12-08T00:00:00'), new Date('2026-12-14T12:00:00'), 48.85, 2.35)!;
    // Paris in December: around 8:40 and 16:55.
    expect(sun.sunrise).toBeGreaterThan(8.5);
    expect(sun.sunrise).toBeLessThan(8.9);
    expect(sun.sunset).toBeGreaterThan(16.8);
    expect(sun.sunset).toBeLessThan(17);
    // No sunrise in the polar night.
    expect(periodSun(new Date('2026-12-20T00:00:00'), new Date('2026-12-21T12:00:00'), 78.2, 15.6)).toBeNull();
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

  it('range par mois et par heure, janvier d’abord, seulement les mois avec des visites', () => {
    const grid = monthHourGrid([...visits, visit('2027-01-05T09:30:00'), visit('2025-12-20T08:05:00')]);

    expect(grid.map(row => row.month)).toEqual([0, 11]);
    // The years add up.
    expect(grid[1]!.values[8]).toBe(3);
    expect(grid[1]!.values[14]).toBe(1);
    expect(grid[0]!.values[9]).toBe(1);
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

  it('répartit chaque espèce par heure', () => {
    const [pie, geai] = speciesPerHour(visits, [1, 2]);
    expect(pie![8]).toBe(1);
    expect(pie![14]).toBe(1);
    expect(geai![8]).toBe(1);
  });

  it('passe des jours aux semaines puis aux mois quand la période s’allonge', () => {
    const bars = (from: string, to: string) =>
      periodBars(visits, new Date(`${from}T00:00:00`), speciesColors([1]), new Date(`${to}T18:00:00`));
    expect(bars('2026-12-01', '2026-12-31')).toMatchObject({ step: 'day', bars: { length: 31 } });

    // Weeks counted back from today: the last one is whole, the first is what is left.
    const season = bars('2026-12-01', '2027-02-28');
    expect(season).toMatchObject({ step: 'week', bars: { length: 13 } });
    expect(season.bars.at(-1)).toMatchObject({
      from: new Date('2027-02-22T00:00:00'),
      to: new Date('2027-02-28T00:00:00'),
    });
    expect(season.bars[0]!.to).toEqual(new Date('2026-12-06T00:00:00'));
    expect(season.bars[1]).toMatchObject({ visits: 5, species: 3 });

    const year = bars('2026-02-01', '2027-01-15');
    expect(year).toMatchObject({ step: 'month', bars: { length: 12 } });
    expect(year.bars[10]).toMatchObject({ from: new Date('2026-12-01T00:00:00'), visits: 5 });
  });

  it('empile les visites par espèce principale, les espèces sans couleur ensemble', () => {
    const colored = speciesColors([1]);
    const { bars: days } = periodBars(
      visits,
      new Date('2026-12-06T00:00:00'),
      colored,
      new Date('2026-12-09T18:00:00'),
    );
    expect(days.map(({ visits, parts, species }) => ({ visits, parts, species }))).toEqual([
      { visits: 0, parts: [], species: 0 },
      {
        visits: 2,
        parts: [
          { id: 1, visits: 1 },
          { id: null, visits: 1 },
        ],
        species: 2,
      },
      {
        visits: 2,
        parts: [
          { id: 1, visits: 1 },
          { id: null, visits: 1 },
        ],
        species: 1,
      },
      { visits: 1, parts: [{ id: null, visits: 1 }], species: 1 },
    ]);
    expect(periodHours(visits, colored)[8]).toEqual({
      visits: 2,
      parts: [
        { id: 1, visits: 1 },
        { id: null, visits: 1 },
      ],
    });
  });

  it('dessine une visite avec l’espèce qui avait le plus d’oiseaux', () => {
    expect(
      mainSpecies({
        species: [
          { id: 1, birds: 1 },
          { id: 2, birds: 3 },
        ],
      }),
    ).toBe(2);
    expect(mainSpecies({ species: [] })).toBeNull();
  });

  it('donne une couleur différente aux premières espèces seulement', () => {
    const colors = speciesColors([5, 4, 3, 2, 1, 0, 9]);
    expect(new Set(colors.values()).size).toBe(6);
    expect(colors.has(9)).toBe(false);
  });

  it('laisse sa couleur à une espèce habituelle, où qu’elle soit classée', () => {
    const slots = new Map([
      [7, 2],
      [3, 1],
    ]);
    const colors = speciesColors([5, 3, 7], slots);
    expect(colors.get(3)).toBe(SPECIES_COLORS[0]);
    expect(colors.get(7)).toBe(SPECIES_COLORS[1]);
    // The others take the colors left, and the ranking's order is kept.
    expect(colors.get(5)).toBe(SPECIES_COLORS[2]);
    expect([...colors.keys()]).toEqual([5, 3, 7]);
    // A holder keeps its color even after six others.
    expect(speciesColors([10, 11, 12, 13, 14, 15, 7], slots).get(7)).toBe(SPECIES_COLORS[1]);
    expect(speciesColors([10, 11, 12, 13, 14, 15, 7], slots).has(15)).toBe(false);
  });

  it('attribue les couleurs libres aux espèces les plus vues, et ne les déplace pas avec le classement', () => {
    const first = assignColorSlots(
      new Map([
        [1, 40],
        [2, 12],
        [3, 2],
      ]),
      new Map(),
    );
    // Seen twice only: not a usual one yet.
    expect([...first]).toEqual([
      [1, 1],
      [2, 2],
    ]);
    // The ranking changed: each keeps its color.
    const later = assignColorSlots(
      new Map([
        [1, 40],
        [2, 90],
        [3, 30],
      ]),
      first,
    );
    expect(later.get(1)).toBe(1);
    expect(later.get(2)).toBe(2);
    expect(later.get(3)).toBe(3);
  });

  it('ne reprend une couleur qu’à une espèce sans visite, ou bien moins vue', () => {
    const held = new Map([1, 2, 3, 4, 5, 6].map(id => [id, id]));
    const visits = new Map([1, 2, 3, 4, 5, 6].map(id => [id, 10 * id]));
    expect(assignColorSlots(new Map([...visits, [7, 15]]), held).has(7)).toBe(false);
    const taken = assignColorSlots(new Map([...visits, [7, 20]]), held);
    expect(taken.get(7)).toBe(1);
    expect(taken.has(1)).toBe(false);
    // Corrected away: its color is free again.
    const freed = assignColorSlots(new Map([...visits, [4, 0], [7, 5]]), held);
    expect(freed.has(4)).toBe(false);
    expect(freed.get(7)).toBe(4);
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
