/**
 * The page of an invitation or of a password reset: reads the token from the address (its fragment, see
 * `accountLinkPath()`), asks the server what it opens, and uses it.
 */
export const useAccountLink = (kind: AccountLinkKind) => {
  const t = useTranslate();
  const route = useRoute();
  const { locale } = useI18n();
  const { fetchSession } = useUserSession();
  const { remember, adopt } = useLocale();

  const token = computed(() => route.hash.slice(1));
  /** `failed`: the server did not answer, the link may still work. */
  const status = ref<'checking' | 'ready' | 'invalid' | 'failed'>('checking');
  const link = ref<OpenedAccountLink>();
  const loading = ref(false);
  const errorMessage = ref<string>();

  const statusOf = (failure: unknown) => (failure as { status?: number }).status;

  const check = async () => {
    status.value = 'checking';
    try {
      link.value = await $fetch<OpenedAccountLink>('/api/account-links/open', {
        method: 'POST',
        body: { kind, token: token.value },
      });
      status.value = 'ready';
    } catch (failure) {
      status.value = statusOf(failure) === 404 ? 'invalid' : 'failed';
    }
  };
  onMounted(check);
  // Another link opened in the same tab only changes the fragment. Using the link leaves the page, and empties it.
  watch(token, value => value && check());

  /** Uses the link (`send` gives the username of the account), then signs in with the password just chosen. */
  const submit = async (password: string, send: (_token: string) => Promise<string>) => {
    loading.value = true;
    errorMessage.value = undefined;
    let username: string;
    try {
      username = await send(token.value);
    } catch (failure) {
      if (statusOf(failure) === 404) status.value = 'invalid';
      else errorMessage.value = errorText(failure) ?? t('auth.errors.failed');
      loading.value = false;
      return;
    }

    const { error } = await authClient.signIn.username({ username, password });
    if (error) return navigateTo('/login', { replace: true });
    await fetchSession();
    if (kind === 'invitation') await remember(locale.value as Locale);
    else await adopt();
    // A new account goes through its first screens from there (`auth.global.ts`).
    await navigateTo('/', { replace: true });
  };

  return { status, link, loading, errorMessage, check, submit };
};
