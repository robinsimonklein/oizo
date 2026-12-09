/** Instance-wide state shown to every account. */
export const useInstance = () => {
  const { data: instance, refresh } = useFetch<{ frigateReadOnly: boolean }>('/api/instance', { key: 'instance' });
  return { instance, refresh };
};
