/**
 * The site whose sun and weather a page follows, and its weather right now: the selected one, otherwise the one of the
 * camera shown. `placed` is empty as long as it has no position.
 */
export const useSiteWeather = () => {
  const site = useSite();
  const { data: sites } = useSites();
  const { cameras } = useCameras();

  const place = computed(
    () =>
      sites.value.find(item => item.id === site.value) ??
      sites.value.find(item => item.id === cameras.value[0]?.siteId) ??
      sites.value[0],
  );
  const placed = computed(() => {
    const { name, latitude, longitude, id } = place.value ?? {};
    return id !== undefined && latitude != null && longitude != null ? { id, name: name!, latitude, longitude } : null;
  });

  const {
    data: weather,
    status,
    refresh,
  } = useAsyncData(
    'site-weather',
    async () => (placed.value ? await $fetch<Weather | null>(`/api/sites/${placed.value.id}/weather`) : null),
    { server: false, watch: [() => placed.value?.id] },
  );
  // The weather of an hour ago says more than a gray block; an older one would be wrong.
  const loaded = useKept(
    'site-weather',
    { data: weather, status },
    { params: () => (placed.value ? [placed.value.id] : null), maxAge: 60 * 60_000 },
  );
  useRefresh(refresh, 5 * 60_000);

  return { place, placed, weather, loaded };
};
