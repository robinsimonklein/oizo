/** What this browser remembers about an account's passkey: `created` here, or the offer put off (`later`). */
const storageKey = (userId: string) => `oizo:passkey:${userId}`;

/**
 * The offer to create a passkey, made where the person already is rather than left to find in the settings: after
 * signing in with a password (`PasskeyOfferModal`) and on the account's first screen (`/onboarding`). It is made once
 * per browser, and only where passkeys work (`usePasskeys()`).
 */
export const usePasskeyOffer = () => {
  const t = useTranslate();
  const toast = useToast();
  const { user } = useUserSession();
  const { available } = usePasskeys();

  /** Set by the sign-in page when the password was typed: the moment to make the offer. */
  const pending = useState('passkey-offer', () => false);
  /** What the browser remembers, read again after each change. */
  const answer = useState<string | null>('passkey-offer-answer', () => null);

  const read = () => {
    if (import.meta.client && user.value) answer.value = localStorage.getItem(storageKey(user.value.id));
  };
  const remember = (value: 'created' | 'later') => {
    if (!user.value) return;
    localStorage.setItem(storageKey(user.value.id), value);
    answer.value = value;
  };
  onMounted(read);
  watch(() => user.value?.id, read);

  /** True when the offer can be made: passkeys work here, and this browser has neither one nor a refusal. */
  const due = computed(() => available.value && !!user.value && !answer.value);

  /** Creates a passkey named after this browser. False when it was given up or failed (a toast tells the failure). */
  const create = async () => {
    const { error } = await authClient.passkey.addPasskey({ name: passkeyName(navigator.userAgent) || undefined });
    if (!error) {
      remember('created');
      toast.add({ title: t('settings.passkeys.added'), color: 'success' });
      return true;
    }
    if (isPasskeyDismissed(error)) return false;
    // The device already holds one for this account: nothing left to offer here.
    if ('code' in error && error.code === 'ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED') remember('created');
    toast.add({ title: authErrorMessage(t, error), color: 'error' });
    return false;
  };

  /** Not now: this browser does not ask again. The settings still offer it. */
  const later = () => {
    remember('later');
    pending.value = false;
  };

  /** This browser just signed in with a passkey: it has one. */
  const signedInWithPasskey = () => {
    read();
    remember('created');
  };

  return { pending, due, create, later, signedInWithPasskey };
};
