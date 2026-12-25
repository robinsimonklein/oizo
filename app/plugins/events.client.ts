// The events stream follows the session: opened when signing in, closed when signing out. The plugin runs after
// `auth.ts`, which reads the session.
export default defineNuxtPlugin(nuxtApp => {
  const { loggedIn, mayOpen, fetchSession } = useUserSession();
  const router = useRouter();
  watch(loggedIn, value => (value ? openEvents() : closeEvents()), { immediate: true });

  // The account's role changed: the interface follows it at once, and leaves a page it no longer opens.
  onAccountEvent(async () => {
    await fetchSession().catch(() => {});
    if (loggedIn.value && !mayOpen(router.currentRoute.value.meta.auth))
      await nuxtApp.runWithContext(() => navigateTo('/'));
  });
});
