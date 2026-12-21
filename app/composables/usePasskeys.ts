/**
 * Whether this browser, at this address, can use passkeys: it supports them, the page is served over https (or on
 * localhost), and its host is the one they are bound to (`passkeyHost()` on the server). Only true once mounted.
 */
export const usePasskeys = () => {
  const { data } = useFetch<{ host: string }>('/api/passkeys', { key: 'passkeys' });
  const mounted = useMounted();

  const available = computed(
    () =>
      mounted.value &&
      window.isSecureContext &&
      'PublicKeyCredential' in window &&
      location.hostname === data.value?.host,
  );

  return { available };
};
