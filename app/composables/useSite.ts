/** The selected site (identifier), kept from one visit to the next. Empty: all sites. */
export const useSite = () => useCookie<number | null>('oizo-site', { default: () => null, maxAge: 365 * 24 * 3600 });

/** The known sites, shared between the selector and the pages. */
export const useSites = () => {
  const sites = useFetch<Site[]>('/api/sites', { key: 'sites', default: () => [] });
  useKept('sites', sites);
  return sites;
};

/** The `site` parameter of API calls: absent for all sites. */
export const useSiteQuery = () => {
  const site = useSite();
  return computed(() => site.value ?? undefined);
};
