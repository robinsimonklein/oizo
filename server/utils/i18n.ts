import {
  compile,
  type CoreContext,
  createCoreContext,
  registerMessageCompiler,
  registerMessageResolver,
  resolveValue,
  translate,
} from '@intlify/core-base';
import { getCookie, getHeader, HTTPError, type H3Event } from 'nitro/h3';
import en from '../../i18n/locales/en.json';
import fr from '../../i18n/locales/fr.json';
import de from '../../i18n/locales/de.json';
import es from '../../i18n/locales/es.json';
import {
  DEFAULT_LOCALE,
  isLocale,
  LOCALE_COOKIE,
  type Locale,
  parseAcceptLanguage,
  PLURAL_RULES,
  type Translate,
} from '../../shared/utils/locale';

// The server reads the very files the browser loads (`i18n/locales/`), with the same message engine as vue-i18n: a
// single source of truth, the same syntax (`{name}` parameters, `one | other` plurals).
registerMessageCompiler(compile);
registerMessageResolver(resolveValue);

const messages: Record<Locale, typeof en> = { en, fr, de, es };
const contexts = new Map<Locale, CoreContext>();

const createContext = (locale: Locale) =>
  createCoreContext({
    locale,
    fallbackLocale: DEFAULT_LOCALE,
    messages,
    pluralRules: PLURAL_RULES,
    missingWarn: false,
    fallbackWarn: false,
  }) as unknown as CoreContext;

/**
 * The translation function of a language. A `count` parameter chooses the plural form:
 * `t('summary.visits', { count: 2 })` reads "2 visits".
 */
export const translator = (locale: Locale = DEFAULT_LOCALE): Translate => {
  let context = contexts.get(locale);
  if (!context) contexts.set(locale, (context = createContext(locale)));
  const current = context;

  return (key, named = {}) => {
    const plural = typeof named.count === 'number' ? named.count : undefined;
    const result =
      plural === undefined ? translate(current, key, named as never) : translate(current, key, named as never, plural);
    return String(result);
  };
};

/**
 * The language of a request: the cookie the interface keeps (itself aligned with the account's setting), otherwise the
 * browser's preferences, otherwise English.
 */
export const requestLocale = (event: H3Event): Locale => {
  const cookie = getCookie(event, LOCALE_COOKIE);
  if (isLocale(cookie)) return cookie;
  return parseAcceptLanguage(getHeader(event, 'accept-language')) ?? DEFAULT_LOCALE;
};

/** The translation function in the language of a request. */
export const translatorFor = (event: H3Event): Translate => translator(requestLocale(event));

/** An error whose message is in the language of the request. */
export const httpError = (event: H3Event, status: number, key: string, named?: Record<string, unknown>) =>
  new HTTPError({ status, message: translatorFor(event)(key, named) });

/** An error whose message is a translation key: it is written in the language of whoever finally reads it. */
export class TranslatedError extends Error {
  constructor(
    readonly key: string,
    readonly params: Record<string, unknown> = {},
  ) {
    super(translator()(key, params));
  }
}

/** The message of an error, translated when it can be. */
export const errorMessage = (error: unknown, t: Translate = translator()) =>
  error instanceof TranslatedError
    ? t(error.key, error.params)
    : error instanceof Error
      ? error.message
      : String(error);
