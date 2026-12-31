/**
 * How many visits are left to review on the selected site: shown next to "Visits" in the navigation, and kept up to
 * date as visits change. Shared: the side column and the tab bar ask for it once. Nothing for an observer, who reviews
 * nothing.
 */
export const useReviewCount = () => {
  const { mayEdit } = useUserSession();
  const site = useSiteQuery();
  const { data, status, refresh } = useFetch<{ count: number }>('/api/visits/review-count', {
    key: 'review-count',
    query: { site },
    server: false,
    dedupe: 'defer',
    immediate: mayEdit.value,
  });
  useKept('review-count', { data, status }, { params: () => [site.value] });
  // An observer who may now edit has something to review.
  watch(mayEdit, value => value && refresh());
  // A visit in progress changes every few seconds: one question once it is quiet is enough.
  useVisitEvents(useDebounceFn(() => mayEdit.value && refresh(), 2000));
  return computed(() => (mayEdit.value ? (data.value?.count ?? 0) : 0));
};
