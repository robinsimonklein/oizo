/** The machines of the installation, followed live while the page is open. `devices` is empty until they are read. */
export const useDevices = () => {
  const { data: devices, error, refresh } = useFetch<Device[]>('/api/devices', { key: 'devices', server: false });
  // What a device stops saying is not an event: the list is read again now and then, to show it offline.
  useRefresh(refresh, 60_000);

  // Each report as the server gets it. The browser connects again by itself when the stream is cut.
  let stream: EventSource | undefined;
  onMounted(() => {
    stream = new EventSource('/api/devices/events');
    stream.addEventListener('report', message => {
      const device = JSON.parse(message.data) as Device;
      const known = devices.value;
      if (!known) return;
      devices.value = known.some(other => other.id === device.id)
        ? known.map(other => (other.id === device.id ? device : other))
        : // A device seen for the first time: the server knows where it goes in the list.
          (void refresh(), known);
    });
    // After a cut, what was said meanwhile is missing.
    stream.addEventListener('open', () => void refresh());
  });
  onBeforeUnmount(() => stream?.close());

  return { devices, error, refresh };
};
