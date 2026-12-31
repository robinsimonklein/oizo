/**
 * Looks at the browser before the component is first drawn, so that what depends on it does not push the page once
 * there. On a page rendered on the server, which could not look, once mounted: the browser first takes it over as is.
 */
export const onceInBrowser = (look: () => unknown) => {
  const { isHydrating, payload } = useNuxtApp();
  if (import.meta.server || (isHydrating && payload.serverRendered)) onMounted(look);
  else look();
};
