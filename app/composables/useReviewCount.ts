/**
 * How many visits are left to review on the selected site: shown next to "Visits" in the navigation, and kept up to
 * date as visits change. Shared: the side column and the tab bar ask for it once.
 */
export const useReviewCount = () => {
  const { data, refresh } = useFetch<{ count: number }>('/api/visits/review-count', {
    key: 'review-count',
    query: { site: useSiteQuery() },
    server: false,
    dedupe: 'defer',
  });
  // A visit in progress changes every few seconds: one question once it is quiet is enough.
  useVisitEvents(useDebounceFn(() => refresh(), 2000));
  return computed(() => data.value?.count ?? 0);
};
