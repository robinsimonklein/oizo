// In development, the service worker only runs when asked (`OIZO_DEV_SERVICE_WORKER`, `pwa` in `nuxt.config.ts`). One
// that an earlier run registered would otherwise stay in the browser: it would keep going through every module of the
// development server, and its successor, a new one at each start of the server, would wait to take over. It is removed,
// with what it kept, and the page loads again once, from the server alone.
export default defineNuxtPlugin({
  name: 'oizo:dev-service-worker',
  setup() {
    if (!import.meta.dev || useRuntimeConfig().public.devServiceWorker || !('serviceWorker' in navigator)) return;

    void (async () => {
      const registrations = await navigator.serviceWorker.getRegistrations();
      if (!registrations.length) return;
      await Promise.all(registrations.map(registration => registration.unregister()));
      if ('caches' in window) await Promise.all((await caches.keys()).map(key => caches.delete(key)));
      if (navigator.serviceWorker.controller) window.location.reload();
    })().catch(() => {});
  },
});
