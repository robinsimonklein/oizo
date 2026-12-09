// The account's language wins over what the browser says. The plugin runs after `auth.ts`, which reads the session.
export default defineNuxtPlugin(async (nuxtApp): Promise<void> => {
  const { user } = useUserSession();
  const { locale, setLocale } = nuxtApp.$i18n;
  // The server fetched its data in the language of the request, not of the account: fetch it again once mounted.
  const stale = useState('locale:stale', () => false);

  const saved = user.value?.locale;
  if (isLocale(saved) && saved !== locale.value) {
    stale.value = true;
    await setLocale(saved);
  }

  nuxtApp.hook('app:mounted', async () => {
    if (stale.value) {
      stale.value = false;
      await refreshNuxtData();
    }
    // An account created before the languages existed takes the one it is currently read in.
    if (user.value && !user.value.locale) await useLocale().remember(locale.value as Locale);
  });
});
