/** The interface language: its choices, and the switch (kept on the account when signed in, otherwise in the cookie). */
export const useLocale = () => {
  const { locale, setLocale } = useI18n();
  const { user, patchUser } = useUserSession();

  const choices = LOCALES.map(value => ({ value, label: LOCALE_NAMES[value] }));

  /** Saves the language on the account, if there is one. */
  const remember = async (value: Locale) => {
    if (!user.value) return;
    const { error } = await authClient.updateUser({ locale: value });
    if (!error) patchUser({ locale: value });
  };

  const switchTo = async (value: Locale) => {
    if (value === locale.value) return;
    await setLocale(value);
    await remember(value);
    // What the server wrote in the previous language (species names, summaries) is fetched again.
    await refreshNuxtData();
  };

  /** After signing in: the account's language applies, or an account without one takes the current language. */
  const adopt = async () => {
    const saved = user.value?.locale;
    if (!isLocale(saved)) return remember(locale.value as Locale);
    if (saved !== locale.value) {
      await setLocale(saved);
      await refreshNuxtData();
    }
  };

  return { locale, choices, switchTo, remember, adopt };
};
