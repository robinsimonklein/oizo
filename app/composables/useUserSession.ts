import { parseJSON } from 'better-auth/client';
import type { PageMeta } from '#app';

// Session without its `token`: it is serialized in the HTML, and kept on the device, while its cookie is `httpOnly`.
type UserSession = { user: AuthSession['user']; session: Omit<AuthSession['session'], 'token'> };

/** Where the device keeps the account it is signed in with, to open the application without waiting for the server. */
const STORAGE_KEY = 'oizo:session';
/** The server's answer about a session kept on the device, while it is awaited (`plugins/auth.ts`). */
let confirming: Promise<unknown> = Promise.resolve();

export const useUserSession = () => {
  const session = useState<UserSession | null>('auth:session', () => null);
  // During SSR, what better-auth needs to read the session of the incoming request.
  const headers = useRequestHeaders(['cookie', 'host', 'x-forwarded-for', 'x-forwarded-host', 'x-forwarded-proto']);
  const setCookie = import.meta.server ? useResponseHeader('set-cookie') : undefined;

  const user = computed(() => session.value?.user ?? null);
  const loggedIn = computed(() => !!session.value);
  const isAdmin = computed(() => user.value?.role === ADMIN_ROLE);
  /** May change what every account sees: everyone but observers. The server refuses them whatever is shown. */
  const mayEdit = computed(() => !!user.value && canEdit(user.value.role));
  /** Whether the role of the account opens a page (`definePageMeta({ auth })`). */
  const mayOpen = (auth: PageMeta['auth']) =>
    auth === 'admin' ? isAdmin.value : auth === 'editor' ? mayEdit.value : true;

  const fetchSession = async () => {
    const response = await $fetch.raw<AuthSession | null>('/api/auth/get-session', {
      headers,
      // Converts ISO dates back to `Date`, like the better-auth client.
      parseResponse: parseJSON,
    });

    // When better-auth extends the session during SSR, its new cookie must reach the browser.
    const cookies = response.headers.getSetCookie();
    if (setCookie && cookies.length) setCookie.value = cookies;

    const data = response._data;
    if (!data) {
      session.value = null;
      return;
    }
    // eslint-disable-next-line no-unused-vars, @typescript-eslint/no-unused-vars
    const { token, ...safeSession } = data.session;
    session.value = { user: data.user, session: safeSession };
  };

  /** Updates the account as the browser knows it (after the server accepted the change). */
  const patchUser = (changes: Partial<AuthSession['user']>) => {
    if (session.value) session.value = { ...session.value, user: { ...session.value.user, ...changes } };
  };

  const signOut = async () => {
    await authClient.signOut();
    session.value = null;
    await navigateTo('/login');
  };

  /**
   * In the browser, the session kept on the device, if any, until the server confirms it (`plugins/auth.ts`). It holds
   * no secret: only what the pages show of the account, the cookie stays the proof.
   */
  const restoreSession = () => {
    try {
      const kept = localStorage.getItem(STORAGE_KEY);
      if (kept) session.value = parseJSON<UserSession>(kept);
    } catch {
      localStorage.removeItem(STORAGE_KEY);
    }
    return loggedIn.value;
  };

  /** Asks the server about the session kept on the device; `confirmed` waits for its answer. */
  const confirmSession = () => (confirming = fetchSession().catch(() => {}));
  /** Settled once the server has answered about the session kept on the device, if it was asked. */
  const confirmed = () => confirming;

  /**
   * Keeps the session on the device as it changes: signed in, account changed, signed out. The answers kept with it
   * (`useKept`) go with the account they were given to.
   */
  const keepSession = () => {
    watch(
      session,
      value =>
        value ? localStorage.setItem(STORAGE_KEY, JSON.stringify(value)) : localStorage.removeItem(STORAGE_KEY),
      { deep: true },
    );
    watch(
      () => user.value?.id,
      (_, previous) => previous && forgetKept(),
      { flush: 'sync' },
    );
  };

  return {
    user,
    loggedIn,
    isAdmin,
    mayEdit,
    mayOpen,
    fetchSession,
    patchUser,
    signOut,
    restoreSession,
    confirmSession,
    confirmed,
    keepSession,
  };
};
