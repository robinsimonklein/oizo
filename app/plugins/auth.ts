// The session is read before the first navigation. A page rendered on the server (shared links) reads it there and
// passes it to the browser in the payload. The application's own pages are rendered in the browser: the account this
// device was signed in with opens them at once, and the server confirms it behind; without one, it is asked first.
export default defineNuxtPlugin(async nuxtApp => {
  if (import.meta.client && nuxtApp.payload.serverRendered) return;
  const { loggedIn, fetchSession, restoreSession, confirmSession, keepSession } = useUserSession();
  if (import.meta.server) return fetchSession();

  keepSession();
  if (!restoreSession()) {
    // Signed out while the application was closed: what it kept goes too.
    forgetKept();
    return fetchSession();
  }

  // Unreachable server (offline, restarting): the kept session stays until the next answer.
  const router = useRouter();
  Promise.all([confirmSession(), router.isReady()]).then(() => {
    // Signed out meanwhile (elsewhere, or the session expired): the page asks for the sign-in again.
    const auth = router.currentRoute.value.meta.auth ?? true;
    if (!loggedIn.value && auth !== false && auth !== 'guest' && auth !== 'setup') {
      return nuxtApp.runWithContext(() => navigateTo('/login'));
    }
  });
});
