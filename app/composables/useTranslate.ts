/**
 * The translation function, with the same convention as the server's (`server/utils/i18n.ts`): a `count` parameter
 * chooses the plural form, `t('summary.visits', { count: 2 })` reads "2 visits".
 */
export const useTranslate = (): Translate => {
  const { t } = useI18n();
  return (key, named = {}) => (typeof named.count === 'number' ? t(key, named, named.count) : t(key, named));
};
