// A new version of the application, once the service worker has fetched it (`$pwa.needRefresh`), replaces the one
// displayed without interrupting anyone: on the next change of page, or while the page is hidden. An installed
// application is rarely started again, the phone brings back the page it kept: so a new version is looked for each
// time the page is shown again, and not only when it loads.
import { START_LOCATION } from 'vue-router';

/** When the page last loaded itself for a new version (`sessionStorage`). */
const RELOADED_KEY = 'oizo-update-reload';
/** How long after such a load the page does not load itself again for a new version. */
const RELOAD_PAUSE_MS = 60_000;

export default defineNuxtPlugin({
  name: 'oizo:update',
  // `$pwa` comes from the PWA module's own plugin.
  dependsOn: ['vite-pwa:nuxt:client:plugin'],
  setup(nuxtApp) {
    const pwa = nuxtApp.$pwa;
    if (!pwa || !('serviceWorker' in navigator)) return;

    const visibility = useDocumentVisibility();

    // A video being played (the native player hides the page on iPhone) or a field being filled is not thrown away.
    const busy = () => {
      const focused = document.activeElement;
      return (
        !!document.fullscreenElement ||
        [...document.querySelectorAll('video')].some(video => !video.paused && !video.ended) ||
        focused instanceof HTMLInputElement ||
        focused instanceof HTMLTextAreaElement
      );
    };
    const reloadHidden = () => {
      if (pwa.needRefresh && visibility.value === 'hidden' && !busy()) void pwa.updateServiceWorker(true);
    };

    watch(() => pwa.needRefresh, reloadHidden);
    watch(visibility, value => {
      if (value === 'hidden') return reloadHidden();
      navigator.serviceWorker
        .getRegistration()
        .then(registration => registration?.update())
        // Offline, or the server restarting: the next time will do.
        .catch(() => {});
    });

    // A change of page is a full load once a new version waits. The load waits for the new worker to take over: the
    // current one would give the shell of the version being left. Past a few seconds, it goes anyway. The page's first
    // route is not a change of page: blocking it would leave the page blank. Nor is a page that was just loaded for a
    // new version blocked again: a worker that never takes over would otherwise load the page over and over.
    useRouter().beforeEach((to, from) => {
      if (!pwa.needRefresh || from === START_LOCATION) return;
      if (Date.now() - Number(sessionStorage.getItem(RELOADED_KEY) ?? 0) < RELOAD_PAUSE_MS) return;
      let reloading = false;
      const reload = () => {
        if (reloading) return;
        reloading = true;
        sessionStorage.setItem(RELOADED_KEY, String(Date.now()));
        reloadNuxtApp({ path: to.fullPath, force: true });
      };
      navigator.serviceWorker.addEventListener('controllerchange', reload, { once: true });
      setTimeout(reload, 3000);
      void pwa.updateServiceWorker(false);
      return false;
    });
  },
});
