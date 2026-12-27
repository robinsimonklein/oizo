/** What Frigate says of its cameras (administrators): their names, or why it does not answer. */
export const useFrigateCameras = () => {
  const { data, refresh, status } = useFetch<AppStatus>('/api/status', { key: 'status', server: false });
  const { data: sites } = useSites();
  const frigate = computed(() => data.value?.frigate);
  /** The cameras Frigate declares, empty while it does not answer. */
  const names = computed(() => (frigate.value?.ok ? frigate.value.cameras : []));
  /** Those that have no site yet. */
  const free = computed(() => {
    const known = new Set(sites.value.flatMap(site => site.cameras.map(camera => camera.frigateName)));
    return names.value.filter(name => !known.has(name));
  });
  return { frigate, names, free, refresh, status };
};
