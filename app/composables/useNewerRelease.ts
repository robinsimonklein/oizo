/**
 * The version of the application published since the one that runs, if any. Shared by the list of the settings and the
 * About page; administrators only, who are the ones to update the instance.
 */
export const useNewerRelease = () => {
  const { isAdmin } = useUserSession();
  const { data, refresh } = useFetch<ReleaseState>('/api/release', {
    key: 'release',
    server: false,
    dedupe: 'defer',
    immediate: isAdmin.value,
  });
  // An account made administrator while the settings are open.
  watch(isAdmin, value => value && refresh());
  return computed(() => (isAdmin.value ? (data.value?.newer ?? null) : null));
};
