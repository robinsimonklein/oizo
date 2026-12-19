import type { AsyncDataRequestStatus } from '#app';

/**
 * Whether the component is on screen: false while its page is kept aside (`keepalive` in `definePageMeta`), until it is
 * shown again.
 */
export const useActive = () => {
  const active = ref(true);
  onDeactivated(() => (active.value = false));
  onActivated(() => (active.value = true));
  return readonly(active);
};

/**
 * Calls `refresh` at regular intervals while the component is displayed and its page visible. A hidden page, or one
 * kept aside while another is shown, asks nothing, and catches up at once when shown again.
 */
export const useRefresh = (refresh: () => unknown, delay: number) => {
  const visibility = useDocumentVisibility();
  const active = useActive();
  const { pause, resume } = useIntervalFn(refresh, delay);

  // A page opened in the background starts hidden.
  onMounted(() => visibility.value === 'hidden' && pause());
  watch([visibility, active], ([value, shown]) => {
    if (value !== 'visible' || !shown) return pause();
    refresh();
    resume();
  });
};

/**
 * Whether a fetch has answered once: until then, its list is unknown rather than empty, and a skeleton stands in for
 * it. Fetched again later, what it showed stays.
 */
export const useLoaded = (status: Ref<AsyncDataRequestStatus>) => {
  const answered = (value: AsyncDataRequestStatus) => value === 'success' || value === 'error';
  const loaded = ref(answered(status.value));
  watch(status, value => answered(value) && (loaded.value = true));
  return readonly(loaded);
};
