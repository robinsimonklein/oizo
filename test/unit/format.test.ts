import { describe, expect, it } from 'vitest';
import { translator } from '../../server/utils/i18n';
import {
  compareNames,
  describeDay,
  formatBytes,
  formatDate,
  formatDay,
  formatDayInSentence,
  formatGap,
  formatHour,
  formatLength,
  formatList,
  formatMass,
  formatNumber,
  formatPercent,
  formatChange,
  formatDifference,
  formatPresence,
  formatRainfall,
  formatDayRange,
  formatShortDay,
  formatTemperature,
  formatWind,
  lowercase,
  normalizeSearch,
  monthNames,
} from '../../shared/utils/format';
import { plain } from '../helpers';

// The test time zone is Europe/Paris (see vitest.config.ts).
const NOW = new Date('2026-12-09T12:00:00');

describe('nombres et unités', () => {
  it.each([
    ['fr', 12.4, '12,4'],
    ['en', 12.4, '12.4'],
  ] as const)('met la virgule ou le point selon la langue (%s)', (locale, value, expected) => {
    expect(formatNumber(locale, value, 1)).toBe(expected);
  });

  it('écrit les pourcentages, températures et vitesses', () => {
    expect([plain(formatPercent('fr', 0.7)), formatPercent('en', 0.7)]).toEqual(['70 %', '70%']);
    expect([plain(formatTemperature('fr', 12.4)), formatTemperature('en', 12.4)]).toEqual(['12 °C', '12°C']);
    expect([plain(formatWind('fr', 35)), plain(formatWind('en', 35))]).toEqual(['35 km/h', '35 km/h']);
    expect([plain(formatRainfall('fr', 0.8)), plain(formatRainfall('en', 0.8))]).toEqual(['0,8 mm', '0.8 mm']);
  });

  it('signe les écarts, sauf le zéro', () => {
    expect([plain(formatChange('fr', 0.31)), formatChange('en', -0.25), formatChange('en', 0)]).toEqual([
      '+31 %',
      '-25%',
      '0%',
    ]);
    expect([formatDifference('en', 3), formatDifference('en', -2), formatDifference('en', 0)]).toEqual([
      '+3',
      '-2',
      '0',
    ]);
  });

  it('écrit les tailles et les poids', () => {
    expect([plain(formatLength('fr', 13)), plain(formatLength('en', 13))]).toEqual(['13 cm', '13 cm']);
    expect([plain(formatMass('fr', 11)), plain(formatMass('fr', 1500))]).toEqual(['11 g', '1,5 kg']);
  });

  it('écrit les octets avec les unités de la langue', () => {
    expect([plain(formatBytes('fr', 820)), plain(formatBytes('en', 820))]).toEqual(['820 o', '820 byte']);
    expect([plain(formatBytes('fr', 12_400_000)), plain(formatBytes('en', 12_400_000))]).toEqual(['12 Mo', '12 MB']);
    expect(plain(formatBytes('fr', 2_450_000_000))).toBe('2,5 Go');
  });
});

describe('durées', () => {
  it.each([
    ['fr', 25, '25 min'],
    ['fr', 70, '1 h 10 min'],
    ['fr', 120, '2 h'],
    ['en', 25, '25 mins'],
    ['en', 70, '1 hr 10 mins'],
    ['en', 120, '2 hrs'],
  ] as const)('écrit un écart (%s, %s min)', (locale, minutes, expected) => {
    expect(plain(formatGap(locale, minutes))).toBe(expected);
  });

  it('écrit une présence cumulée', () => {
    expect(plain(formatPresence('fr', 40_000))).toBe('40 s');
    expect(plain(formatPresence('en', 40_000))).toBe('40 secs');
    expect(plain(formatPresence('en', 11_100_000))).toBe('3 hrs 5 mins');
  });
});

describe('jours', () => {
  it('dit aujourd’hui et hier, sinon la date', () => {
    expect(describeDay('fr', NOW, NOW)).toEqual({ relative: true, text: 'aujourd’hui' });
    expect(describeDay('en', NOW, NOW)).toEqual({ relative: true, text: 'today' });
    expect(describeDay('en', new Date('2026-12-08T09:00:00'), NOW)).toEqual({ relative: true, text: 'yesterday' });
    expect(describeDay('fr', new Date('2026-12-05T09:00:00'), NOW)).toEqual({
      relative: false,
      text: 'samedi 5 décembre',
    });
    expect(describeDay('en', new Date('2026-12-05T09:00:00'), NOW)).toEqual({
      relative: false,
      text: 'Saturday 5 December',
    });
  });

  it('met la date dans une phrase', () => {
    const saturday = new Date('2026-12-05T09:00:00');
    expect(formatDay('en', NOW, NOW)).toBe('Today');
    expect(formatDay('fr', saturday, NOW)).toBe('Samedi 5 décembre');
    expect(formatDayInSentence('fr', translator('fr'), saturday, NOW)).toBe('le samedi 5 décembre');
    expect(formatDayInSentence('en', translator('en'), saturday, NOW)).toBe('on Saturday 5 December');
    expect(formatDayInSentence('en', translator('en'), NOW, NOW)).toBe('today');
  });

  it('writes a day for good, with its year when it is not this one', () => {
    expect(formatDate('en', NOW, { now: NOW })).toBe('Wednesday 9 December');
    expect(formatDate('fr', '2025-03-03T09:00:00', { now: NOW })).toBe('Lundi 3 mars 2025');
    expect(formatDate('fr', '2026-03-03T09:00:00', { weekday: false, now: NOW })).toBe('3 mars');
    expect(formatDate('en', '2025-03-03T09:00:00', { weekday: false, now: NOW })).toBe('3 March 2025');
  });

  it('abrège un jour et nomme les mois, janvier d’abord', () => {
    expect(formatShortDay('fr', '2026-12-08T09:00:00')).toBe('8 déc.');
    expect(formatShortDay('en', '2026-12-08T09:00:00')).toBe('8 Dec');
    expect(plain(formatDayRange('fr', '2026-12-08T00:00:00', '2026-12-14T12:00:00', NOW))).toBe('8–14 décembre');
    expect(plain(formatDayRange('de', '2026-11-15T00:00:00', '2026-12-14T12:00:00', NOW))).toBe(
      '15. November – 14. Dezember',
    );
    // Another year than the current one is said.
    expect(plain(formatDayRange('fr', '2025-12-15T00:00:00', '2025-12-21T12:00:00', NOW))).toBe('15–21 décembre 2025');
    expect(monthNames('fr')).toEqual([
      'Janv.',
      'Févr.',
      'Mars',
      'Avr.',
      'Mai',
      'Juin',
      'Juil.',
      'Août',
      'Sept.',
      'Oct.',
      'Nov.',
      'Déc.',
    ]);
    expect(monthNames('en').slice(0, 3)).toEqual(['Jan', 'Feb', 'Mar']);
  });
});

describe('heures, listes et noms', () => {
  it('écrit l’heure d’une colonne à la façon de la langue', () => {
    expect(formatHour(translator('fr'), 6)).toBe('6 h');
    expect(formatHour(translator('en'), 6)).toBe('6:00');
  });

  it('écrit une liste avec le « et » de la langue', () => {
    expect(formatList('fr', ['Mésange', 'Pinson', 'Merle'])).toBe('Mésange, Pinson et Merle');
    expect(formatList('en', ['Tit', 'Finch', 'Blackbird'])).toBe('Tit, Finch and Blackbird');
  });

  it('classe les noms comme la langue le fait', () => {
    expect(['Étourneau', 'Epervier', 'Zostérops', 'Accenteur'].sort(compareNames('fr'))).toEqual([
      'Accenteur',
      'Epervier',
      'Étourneau',
      'Zostérops',
    ]);
  });

  it('cherche un nom sans tenir compte des accents ni de la casse', () => {
    expect(normalizeSearch('Mésange Charbonnière')).toBe('mesange charbonniere');
    expect(normalizeSearch('mesange')).toBe(normalizeSearch('MÉSANGE'));
  });
});

describe('allemand et espagnol', () => {
  const saturday = new Date('2026-12-05T09:00:00');

  it('suit les usages de chaque langue', () => {
    expect([formatNumber('de', 12.4, 1), formatNumber('es', 12.4, 1)]).toEqual(['12,4', '12,4']);
    expect(formatDayInSentence('de', translator('de'), saturday, NOW)).toBe('am Samstag, 5. Dezember');
    expect(formatDayInSentence('es', translator('es'), saturday, NOW)).toBe('el sábado, 5 de diciembre');
    expect([
      formatDayInSentence('de', translator('de'), NOW, NOW),
      formatDayInSentence('es', translator('es'), NOW, NOW),
    ]).toEqual(['heute', 'hoy']);
    expect([formatHour(translator('de'), 6), formatHour(translator('es'), 6)]).toEqual(['6 Uhr', '6:00']);
    expect([formatList('de', ['Meise', 'Fink', 'Amsel']), formatList('es', ['Herrerillo', 'Pinzón', 'Mirlo'])]).toEqual(
      ['Meise, Fink und Amsel', 'Herrerillo, Pinzón y Mirlo'],
    );
  });

  it('garde les majuscules de l’allemand dans une phrase', () => {
    expect([lowercase('en', 'Fog'), lowercase('fr', 'Brouillard'), lowercase('es', 'Niebla')]).toEqual([
      'fog',
      'brouillard',
      'niebla',
    ]);
    expect(lowercase('de', 'Nebel')).toBe('Nebel');
  });
});
