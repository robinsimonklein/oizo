import { parseJSON } from 'better-auth/client';

// Session without its `token`: it is serialized in the HTML, while its cookie is `httpOnly`.
type UserSession = { user: AuthSession['user']; session: Omit<AuthSession['session'], 'token'> };

export const useUserSession = () => {
  const session = useState<UserSession | null>('auth:session', () => null);
  // During SSR, what better-auth needs to read the session of the incoming request.
  const headers = useRequestHeaders(['cookie', 'host', 'x-forwarded-for', 'x-forwarded-host', 'x-forwarded-proto']);
  const setCookie = import.meta.server ? useResponseHeader('set-cookie') : undefined;

  const user = computed(() => session.value?.user ?? null);
  const loggedIn = computed(() => !!session.value);
  const isAdmin = computed(() => user.value?.role === 'admin');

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

  return { user, loggedIn, isAdmin, fetchSession, patchUser, signOut };
};
