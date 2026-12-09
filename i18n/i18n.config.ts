import { PLURAL_RULES } from '../shared/utils/locale';

export default defineI18nConfig(() => ({
  legacy: false,
  fallbackLocale: 'en',
  // French counts zero as singular.
  pluralRules: PLURAL_RULES,
}));
