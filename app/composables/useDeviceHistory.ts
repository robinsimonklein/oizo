/**
 * The history of a device's measures over the last `hours`, read from the server (which keeps it whether or not a
 * screen is open) and extended by each report that comes in live.
 */
export const useDeviceHistory = (device: () => Device, hours: () => number) => {
  const { data, error } = useFetch<DeviceSeries[]>(() => `/api/devices/${encodeURIComponent(device().id)}/history`, {
    // A bare function in the query is not called: it would be sent as `undefined`, and refused.
    query: computed(() => ({ hours: hours() })),
    server: false,
  });

  // A point of the history is worth a slice of time; a live report only adds its own once the slice has none.

  watch(
    () => device().lastSeenAt,
    seenAt => {
      const series = data.value;
      if (!series) return;
      const width = historySlice(hours());
      const time = Math.floor(new Date(seenAt).getTime() / width) * width;
      const start = time - hours() * 3600_000;

      const next = series.map(item => ({ ...item, points: item.points.filter(([at]) => at >= start) }));
      for (const { name, instance, value } of metricsOf(device().report)) {
        let item = next.find(other => other.name === name && other.instance === instance);
        if (!item) next.push((item = { name, instance, points: [] }));
        if ((item.points.at(-1)?.[0] ?? 0) < time) item.points.push([time, value]);
      }
      data.value = next;
    },
  );

  // Another span is another fetch: unknown again until it answers.
  return { history: data, status: computed(() => (data.value ? 'read' : error.value ? 'failed' : 'loading')) } as const;
};
