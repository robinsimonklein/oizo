// The session is read before the first navigation: during SSR, then passed to the client in the payload.
export default defineNuxtPlugin(async nuxtApp => {
  if (import.meta.client && nuxtApp.payload.serverRendered) return;
  await useUserSession().fetchSession();
});
