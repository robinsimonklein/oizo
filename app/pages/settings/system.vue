<template>
  <UDashboardPanel id="settings-system">
    <template #header>
      <AppNavbar :title="t('nav.system')" back="/settings" />
    </template>

    <template #body>
      <UTabs v-model="span" :items="spans" :content="false" size="sm" class="shrink-0 sm:w-80" />

      <UAlert v-if="error" color="error" variant="subtle" :title="t('system.loadFailed')" />
      <div v-else-if="devices" class="detail:grid-cols-2 grid items-start gap-4">
        <DeviceCard
          v-for="device in devices"
          :key="device.id"
          :device="device"
          :hours="Number(span)"
          @forgotten="refresh()"
        />

        <JobList />

        <UAlert
          v-if="!hasAgent"
          color="neutral"
          variant="subtle"
          icon="i-ph-cpu"
          :title="t('system.addDevice')"
          :description="t('system.addDeviceHint', { topic: `${DEVICE_TOPIC}/<id>` })"
        />
      </div>
    </template>
  </UDashboardPanel>
</template>

<script setup lang="ts">
definePageMeta({ auth: 'admin' });
const t = useTranslate();
useHead({ title: () => `${t('nav.system')} · Oizo` });

const span = ref(String(HISTORY_HOURS[0]));
const spans = computed(() => [
  { label: t('system.last1h'), value: '1' },
  { label: t('system.last24h'), value: '24' },
  { label: t('system.last7d'), value: '168' },
]);

const { data: devices, error, refresh } = useFetch<Device[]>('/api/devices', { key: 'devices', server: false });
// What a device stops saying is not an event: the list is read again now and then, to show it offline.
useRefresh(refresh, 60_000);

const hasAgent = computed(() => devices.value?.some(device => device.kind === 'agent'));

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
</script>
