import { describe, expect, it } from 'vitest';
import { translator } from '../../server/utils/i18n';
import { dayHeadline, daySpecies, highlightOf } from '../../shared/utils/summary';
import type { Locale } from '../../shared/utils/locale';
import type { StatsData, StatsVisit } from '../../shared/utils/stats';
import { plain } from '../helpers';

const species = (id: number, name: string, firstSeenAt: string) => ({ id, name, firstSeenAt, coverId: null });
const visit = (start: string, speciesId: number | null, birds = 1) => ({
  siteId: 1,
  species: speciesId === null ? [] : [{ id: speciesId, birds }],
  startedAt: new Date(start).toISOString(),
  endedAt: null,
  birds,
});
const headline = (list: StatsData['species'], visits: StatsVisit[], from: string, locale: Locale = 'fr') =>
  plain(
    dayHeadline({ visits: visits.length, highlight: highlightOf(list, visits, new Date(from)) }, translator(locale)),
  );

const mesange = species(1, 'Mésange bleue', '2026-12-01T10:00:00');
const pinson = species(2, 'Pinson des arbres', '2026-12-09T09:10:00');
const sittelle = species(3, 'Sittelle torchepot', '2026-12-09T10:00:00');
const MIDNIGHT = '2026-12-09T00:00:00';

describe('ce qui ressort', () => {
  it('titre une période sans visite', () => {
    expect(headline([], [], MIDNIGHT)).toBe('Aucune visite pour le moment.');
    expect(headline([], [], MIDNIGHT, 'en')).toBe('No visits yet.');
  });

  it('retient une nouvelle espèce, ou leur nombre quand il y en a plusieurs', () => {
    const visits = [visit('2026-12-09T09:10:00', 2), visit('2026-12-09T09:20:00', 1)];
    expect(highlightOf([mesange, pinson], visits, new Date(MIDNIGHT))).toEqual({
      kind: 'new',
      species: [{ id: 2, name: 'Pinson des arbres' }],
    });
    expect(headline([mesange, pinson], visits, MIDNIGHT)).toBe('Première visite : Pinson des arbres');
    expect(headline([mesange, pinson], visits, MIDNIGHT, 'en')).toBe('First visit: Pinson des arbres');
    const both = [visit('2026-12-09T09:10:00', 2), visit('2026-12-09T10:00:00', 3)];
    expect(headline([pinson, sittelle], both, MIDNIGHT)).toBe('2 nouvelles espèces');
  });

  it('retient sinon un groupe, sinon l’espèce la plus vue', () => {
    const visits = [visit('2026-12-09T09:00:00', 1, 3), visit('2026-12-09T10:00:00', 1)];
    expect(highlightOf([mesange], visits, new Date(MIDNIGHT))).toEqual({
      kind: 'group',
      speciesId: 1,
      name: 'Mésange bleue',
      birds: 3,
    });
    expect(headline([mesange], visits, MIDNIGHT)).toBe('Plus grand groupe : Mésange bleue, 3 à la fois');
    const alone = [visit('2026-12-09T09:00:00', 1), visit('2026-12-09T10:00:00', 1)];
    expect(highlightOf([mesange], alone, new Date(MIDNIGHT))).toEqual({
      kind: 'top',
      speciesId: 1,
      name: 'Mésange bleue',
      visits: 2,
    });
    expect(headline([mesange], alone, MIDNIGHT)).toBe('Espèce la plus vue : Mésange bleue');
  });

  it('compte les nouvelles espèces depuis le début de la période', () => {
    const visits = [visit('2026-12-03T09:00:00', 2), visit('2026-12-09T09:00:00', 1, 2)];
    expect(headline([mesange, pinson], visits, '2026-12-03T00:00:00')).toBe('Première visite : Pinson des arbres');
    expect(headline([mesange, pinson], visits, '2026-12-09T09:30:00')).toBe(
      'Plus grand groupe : Mésange bleue, 2 à la fois',
    );
  });
});

describe('espèces d’une période', () => {
  const now = new Date('2026-12-09T17:00:00');
  const window = { from: new Date(MIDNIGHT), to: new Date('2026-12-10T00:00:00') };

  it('liste les espèces du jour, la plus vue d’abord, et repère les nouvelles', () => {
    const visits = [
      visit('2026-12-08T09:00:00', 3),
      visit('2026-12-09T09:10:00', 2),
      visit('2026-12-09T09:20:00', 1),
      visit('2026-12-09T09:40:00', 1),
    ];
    expect(daySpecies({ species: [pinson, mesange, sittelle], visits }, window, now)).toEqual([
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
      daySpecies({ species: [pinson, mesange], visits, sectors }, window, now).map(item => [item.id, item.rarity]),
    );
    expect(rarity.get(1)).toEqual({ level: 'common', share: expect.closeTo(0.05), outOfSeason: false });
    expect(rarity.get(2)).toEqual({ level: 'rare', share: 0, outOfSeason: true });
  });
});
