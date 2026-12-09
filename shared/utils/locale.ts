import type { PluralizationRule } from '@intlify/core-base';

/** Languages of the interface. Adding one: a file in `i18n/locales/`, an entry here and in `nuxt.config.ts`. */
export const LOCALES = ['en', 'fr', 'de', 'es'] as const;
export type Locale = (typeof LOCALES)[number];

export const DEFAULT_LOCALE: Locale = 'en';

/** Name of each language in itself, for the language pickers. */
export const LOCALE_NAMES: Record<Locale, string> = {
  en: 'English',
  fr: 'Français',
  de: 'Deutsch',
  es: 'Español',
};

/**
 * Tag handed to `Intl` for dates, numbers and units. English follows British conventions (24-hour clock, day before
 * month, metric), as the application is used in Europe.
 */
export const INTL_LOCALES: Record<Locale, string> = { en: 'en-GB', fr: 'fr-FR', de: 'de-DE', es: 'es-ES' };

/** Cookie remembering the language between visits (also read by the server, for its messages). */
export const LOCALE_COOKIE = 'oizo-locale';

export const isLocale = (value: unknown): value is Locale => LOCALES.includes(value as Locale);

/**
 * The first supported language of an `Accept-Language` header, by order of preference.
 * "fr-CH,fr;q=0.9,en;q=0.8" gives "fr".
 */
export const parseAcceptLanguage = (header: string | null | undefined): Locale | null => {
  if (!header) return null;

  const ranked = header
    .split(',')
    .map((part, index) => {
      const [tag = '', ...parameters] = part.trim().split(';');
      const quality = parameters.map(parameter => /^\s*q=([\d.]+)\s*$/.exec(parameter)?.[1]).find(Boolean);
      return { language: tag.trim().toLowerCase().split('-')[0] ?? '', quality: quality ? Number(quality) : 1, index };
    })
    .filter(({ quality }) => quality > 0)
    .sort((a, b) => b.quality - a.quality || a.index - b.index);

  const match = ranked.find(({ language }) => isLocale(language));
  return match ? (match.language as Locale) : null;
};

/**
 * Plural forms of vue-i18n messages ("one | other", or "none | one | other"). French counts 0 as singular, which
 * vue-i18n does not do by default; English keeps the default rule.
 */
export const PLURAL_RULES: Partial<Record<Locale, PluralizationRule>> = {
  fr: (choice, choicesLength, original) => {
    if (choicesLength !== 2 && original) return original(choice, choicesLength);
    return choice >= 0 && choice < 2 ? 0 : 1;
  },
};

/** The same, as a translation function would receive it. */
export type Translate = (_key: string, _named?: Record<string, unknown>) => string;
