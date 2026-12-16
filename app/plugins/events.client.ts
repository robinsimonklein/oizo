// The events stream follows the session: opened when signing in, closed when signing out. The plugin runs after
// `auth.ts`, which reads the session.
export default defineNuxtPlugin(() => {
  const { loggedIn } = useUserSession();
  watch(loggedIn, value => (value ? openEvents() : closeEvents()), { immediate: true });
});
