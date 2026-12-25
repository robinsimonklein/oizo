declare module '#app' {
  interface PageMeta {
    /**
     * - `true` (default): page reserved for signed-in accounts.
     * - `'guest'`: sign-in, reserved for visitors.
     * - `'setup'`: first launch, as long as no account exists.
     * - `'admin'`: reserved for administrators.
     * - `'editor'`: reserved for the accounts that may edit (not observers).
     * - `false`: public, open to anyone, signed in or not (shared links).
     */
    auth?: boolean | 'guest' | 'setup' | 'admin' | 'editor';
  }
}

export default defineNuxtRouteMiddleware(async to => {
  const { loggedIn, mayOpen, confirmed } = useUserSession();
  const auth = to.meta.auth ?? true;
  if (auth === false) return;
  // A session kept on the device opens the account's pages at once; to send it away from the sign-in, or to tell a
  // role, the server's answer is awaited.
  if (auth !== true) await confirmed();

  if (loggedIn.value) {
    if (auth === 'guest' || auth === 'setup' || !mayOpen(auth)) return navigateTo('/');
    // The account's first screen, once. The wizard of a new instance comes first.
    if (auth === true && to.path !== '/onboarding' && (await useOnboarding().needed())) {
      return navigateTo('/onboarding', { replace: true });
    }
    // Unless the server, asked on the way, answered that the session kept on the device is over.
    if (loggedIn.value) return;
  }

  const { needed } = await $fetch<{ needed: boolean }>('/api/setup');
  if (needed) return auth === 'setup' ? undefined : navigateTo('/setup');
  if (auth !== 'guest') return navigateTo('/login');
});
