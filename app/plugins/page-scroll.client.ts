/**
 * On a phone the window scrolls, one for every page. A list still there behind what it led to (a main tab, kept aside
 * by `keepalive`, or the list a detail view replaces) is found again where it was left, however it is come back to; any
 * other page follows Nuxt's own rule: its top, or where it was when going back in the history.
 */
export default defineNuxtPlugin(nuxtApp => {
  const router = useRouter();
  const left = new Map<string, number>();
  router.beforeEach((to, from) => {
    if (to.path === from.path) return;
    left.set(from.fullPath, window.scrollY);
    const list = to.matched[0];
    const kept = list && list.path === to.path && (list.meta.keepalive || list === from.matched[0]);
    const top = kept ? left.get(to.fullPath) : undefined;
    if (top === undefined) return;
    to.meta.scrollToTop = false;
    nuxtApp.hooks.hookOnce('page:loading:end', () => {
      if (router.currentRoute.value.fullPath === to.fullPath) window.scrollTo(0, top);
    });
  });
});
