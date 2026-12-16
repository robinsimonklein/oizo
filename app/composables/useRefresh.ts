/**
 * Calls `refresh` at regular intervals while the component is displayed and its page visible. A hidden page asks
 * nothing, and catches up at once when shown again.
 */
export const useRefresh = (refresh: () => unknown, delay: number) => {
  const visibility = useDocumentVisibility();
  const { pause, resume } = useIntervalFn(refresh, delay);

  // A page opened in the background starts hidden.
  onMounted(() => visibility.value === 'hidden' && pause());
  watch(visibility, value => {
    if (value !== 'visible') return pause();
    refresh();
    resume();
  });
};
