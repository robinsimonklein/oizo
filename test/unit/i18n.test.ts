import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { H3Event } from 'nitro/h3';
import { describe, expect, it } from 'vitest';
import en from '../../i18n/locales/en.json';
import fr from '../../i18n/locales/fr.json';
import de from '../../i18n/locales/de.json';
import es from '../../i18n/locales/es.json';
import { errorMessage, httpError, requestLocale, translator, TranslatedError } from '../../server/utils/i18n';
import { isLocale, type Locale, LOCALES, parseAcceptLanguage } from '../../shared/utils/locale';

const request = (headers: Record<string, string> = {}) => new H3Event(new Request('http://oizo.test/', { headers }));

describe('traducteur du serveur', () => {
  it('lit les mêmes fichiers que le navigateur, dans chaque langue', () => {
    expect(translator('en')('visit.unknownSpecies')).toBe('Unknown species');
    expect(translator('fr')('visit.unknownSpecies')).toBe('Espèce inconnue');
    expect(translator('de')('visit.unknownSpecies')).toBe('Unbekannte Art');
    expect(translator('es')('visit.unknownSpecies')).toBe('Especie desconocida');
  });

  it('remplace les paramètres', () => {
    expect(translator('fr')('notifications.messages.newSpecies.body', { site: 'Mangeoire', time: '14:32' })).toBe(
      'Nouvelle espèce sur Mangeoire ! Première visite à 14:32.',
    );
  });

  it('choisit le pluriel avec `count`, et traite 0 comme un singulier en français', () => {
    const t = (locale: Locale, count: number) => translator(locale)('summary.visits', { count });
    expect([0, 1, 2].map(count => t('fr', count))).toEqual(['0 visite', '1 visite', '2 visites']);
    expect([0, 1, 2].map(count => t('en', count))).toEqual(['0 visits', '1 visit', '2 visits']);
    expect([0, 1, 2].map(count => t('de', count))).toEqual(['0 Besuche', '1 Besuch', '2 Besuche']);
    expect([0, 1, 2].map(count => t('es', count))).toEqual(['0 visitas', '1 visita', '2 visitas']);
  });

  it('rend la clé quand elle manque, sans planter', () => {
    expect(translator('fr')('does.not.exist')).toBe('does.not.exist');
  });
});

describe('langue d’une requête', () => {
  it('suit le cookie de l’interface avant les préférences du navigateur', () => {
    expect(requestLocale(request({ cookie: 'oizo-locale=fr', 'accept-language': 'en' }))).toBe('fr');
    expect(requestLocale(request({ cookie: 'oizo-locale=de', 'accept-language': 'fr' }))).toBe('de');
    expect(requestLocale(request({ cookie: 'oizo-locale=it', 'accept-language': 'fr' }))).toBe('fr');
  });

  it('retombe sur l’anglais sans indice', () => {
    expect(requestLocale(request())).toBe('en');
    expect(requestLocale(request({ 'accept-language': 'it-IT,it;q=0.9' }))).toBe('en');
  });

  it('lit Accept-Language dans l’ordre des préférences', () => {
    expect(parseAcceptLanguage('fr-CA,fr;q=0.9,en;q=0.8')).toBe('fr');
    expect(parseAcceptLanguage('en-US,en;q=0.9,fr;q=0.8')).toBe('en');
    expect(parseAcceptLanguage('de-AT,de;q=0.9,en;q=0.5')).toBe('de');
    expect(parseAcceptLanguage('es-MX,es;q=0.9')).toBe('es');
    expect(parseAcceptLanguage('it;q=0.9, fr;q=0.5')).toBe('fr');
    expect(parseAcceptLanguage('it')).toBeNull();
    expect(parseAcceptLanguage(undefined)).toBeNull();
  });

  it('écrit les erreurs HTTP dans cette langue', () => {
    const error = httpError(request({ 'accept-language': 'fr' }), 404, 'errors.siteNotFound');
    expect(error.status).toBe(404);
    expect(error.message).toBe(translator('fr')('errors.siteNotFound'));
    expect(error.message).not.toBe(translator('en')('errors.siteNotFound'));
  });

  it('traduit une erreur à la fin, pour celui qui la lit', () => {
    const error = new TranslatedError('errors.modelServer', { status: 404 });
    expect(errorMessage(error, translator('fr'))).toBe('le serveur répond 404');
    expect(errorMessage(error, translator('en'))).toBe('the server answered 404');
    expect(errorMessage(new Error('boom'), translator('fr'))).toBe('boom');
  });

  it('ne connaît que les langues proposées', () => {
    expect(LOCALES.every(isLocale)).toBe(true);
    expect(isLocale('it')).toBe(false);
    expect(isLocale(null)).toBe(false);
  });
});

describe('fichiers de langue', () => {
  const flatten = (tree: Record<string, unknown>, prefix = ''): Record<string, string> =>
    Object.fromEntries(
      Object.entries(tree).flatMap(([key, value]) =>
        typeof value === 'object' && value !== null
          ? Object.entries(flatten(value as Record<string, unknown>, `${prefix}${key}.`))
          : [[`${prefix}${key}`, String(value)]],
      ),
    );
  const english = flatten(en);
  const translations = { fr: flatten(fr), de: flatten(de), es: flatten(es) };
  const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map(match => match[1]).sort();

  it.each(Object.keys(translations) as (keyof typeof translations)[])('ont les mêmes clés (%s)', locale => {
    expect(Object.keys(translations[locale]).sort()).toEqual(Object.keys(english).sort());
  });

  it.each(Object.keys(translations) as (keyof typeof translations)[])(
    'ont les mêmes paramètres, et aucun texte vide (%s)',
    locale => {
      for (const [key, text] of Object.entries(english)) {
        const translated = translations[locale][key]!;
        expect(text, key).not.toBe('');
        expect(translated, key).not.toBe('');
        expect(placeholders(translated), key).toEqual(placeholders(text));
        // The same plural forms: "one | other".
        expect(translated.split(' | ').length, key).toBe(text.split(' | ').length);
      }
    },
  );

  it('couvrent toutes les clés écrites en dur dans le code', () => {
    const sources: string[] = [];
    const walk = (directory: string) => {
      for (const name of readdirSync(directory)) {
        const path = join(directory, name);
        if (statSync(path).isDirectory()) walk(path);
        else if (/\.(vue|ts)$/.test(name)) sources.push(path);
      }
    };
    for (const directory of ['app', 'server', 'shared']) walk(join(process.cwd(), directory));

    const missing = new Set<string>();
    for (const path of sources) {
      const code = readFileSync(path, 'utf8');
      for (const [, key] of code.matchAll(/(?<![\w.$])\$?t\(\s*'([\w.]+)'/g)) {
        if (!(key! in english)) missing.add(`${path}: ${key}`);
      }
    }
    expect([...missing]).toEqual([]);
  });
});
