<template>
  <UDashboardPanel id="settings-system-device">
    <template #header>
      <AppNavbar :title="device?.name ?? ''" back="/settings/system" back-until="always">
        <UTooltip v-if="forgettable" :text="t('system.forget')">
          <UButton
            icon="i-ph-trash"
            color="neutral"
            variant="ghost"
            :aria-label="t('system.forget')"
            loading-auto
            @click="forget"
          />
        </UTooltip>
      </AppNavbar>
    </template>

    <template #body>
      <UAlert v-if="error" color="error" variant="subtle" :title="t('system.loadFailed')" />
      <div v-else-if="device" class="w-full max-w-4xl space-y-6">
        <UAlert v-if="!device.online" color="warning" variant="subtle" icon="i-ph-warning-circle">
          <template #title>
            {{ t('system.offline') }} ·
            <i18n-t keypath="system.lastReport" scope="global" tag="span">
              <template #time><NuxtTime :datetime="device.lastSeenAt" :locale="intlLocale" relative /></template>
            </i18n-t>
          </template>
        </UAlert>

        <UTabs v-model="span" :items="spans" :content="false" size="sm" class="sm:w-80" />

        <p v-if="!charts.length" class="text-muted text-sm">{{ t('system.noMeasure') }}</p>
        <div v-else class="grid gap-x-8 gap-y-6 sm:grid-cols-2">
          <DeviceMetricChart
            v-for="chart in charts"
            :key="chart.id"
            :chart="chart"
            :series="seriesOf(chart)"
            :status="status"
            :device="device.name"
            :now="current.get(chart.names[0]!)"
            :hours="hours"
            :detail="detail(chart)"
          />
        </div>

        <dl v-if="facts.length" class="divide-default border-default divide-y rounded-lg border text-sm">
          <div v-for="fact in facts" :key="fact.label" class="flex justify-between gap-4 px-3.5 py-2.5">
            <dt class="text-muted min-w-0 break-words">{{ fact.label }}</dt>
            <dd
              class="text-end tabular-nums"
              :class="[fact.class ?? 'text-default', fact.path ? 'min-w-0 break-all' : 'shrink-0']"
            >
              {{ fact.value }}
            </dd>
          </div>
        </dl>
      </div>
    </template>
  </UDashboardPanel>
</template>

<script setup lang="ts">
definePageMeta({ auth: 'admin' });
const t = useTranslate();
const route = useRoute();
const { intlLocale, formatBytes, formatNumber, formatPercent, formatShortDay, formatUptime } = useFormat();

const id = String(route.params.id);
const { devices, error } = useDevices();
const device = computed(() => devices.value?.find(item => item.id === id));
useHead({ title: () => `${device.value?.name ?? t('nav.system')} · Oizo` });
// Forgotten meanwhile, or an old address.
watchEffect(() => {
  if (devices.value && !device.value) void navigateTo('/settings/system', { replace: true });
});

const span = ref(String(HISTORY_HOURS[0]));
const hours = computed(() => Number(span.value));
const spans = computed(() => [
  { label: t('system.last1h'), value: '1' },
  { label: t('system.last24h'), value: '24' },
  { label: t('system.last7d'), value: '168' },
]);
const { history, status } = useDeviceHistory(id, device, hours);

const report = computed<DeviceReport>(() => device.value?.report ?? {});
// What the device says now, for the measures it has only one of.
const current = computed(
  () =>
    new Map(
      metricsOf(report.value)
        .filter(({ instance }) => !instance)
        .map(({ name, value }) => [name, value]),
    ),
);

// Measures with a value now or a history: what a device stopped saying still has its curve.
const charts = computed(() =>
  chartsFor([
    ...(history.value ?? []).filter(item => item.points.length).map(item => item.name),
    ...metricsOf(report.value).map(item => item.name),
  ]).filter(chart => !chart.slow || hours.value > 24),
);
const seriesOf = (chart: DeviceChart) => (history.value ?? []).filter(item => chart.names.includes(item.name));

const usage = ({ used, total }: Usage) => t('system.usage', { used: formatBytes(used), total: formatBytes(total) });
const percent = (value: number) => formatPercent(value / 100);
const detail = (chart: DeviceChart) => {
  const { memoryBytes, diskBytes } = report.value;
  const bytes = chart.id === 'memory' ? memoryBytes : chart.id === 'disk' ? diskBytes : undefined;
  return bytes && usage(bytes);
};

// Oizo's own machine: what it keeps, and where.
const { data: appStatus } = useFetch<AppStatus>('/api/status', {
  key: 'status',
  server: false,
  immediate: id === 'oizo',
});

const facts = computed(() => {
  const { version, uptime, own, volumes = [], disk, diskBytes, cameras = [] } = report.value;
  const rows: { label: string; value: string; class?: string; path?: boolean }[] = [];

  if (version) rows.push({ label: t('system.version'), value: version });
  if (uptime !== undefined) rows.push({ label: t('system.uptime'), value: formatUptime(uptime) });

  // A single disk is the device's storage; several are told apart.
  const full = (value: number) => {
    const level = healthOf('disk', value);
    return level && { warning: 'text-warning', error: 'text-error' }[level];
  };
  if (volumes.length > 1) {
    for (const volume of volumes) {
      const name = device.value?.kind === 'oizo' ? t(`system.folder.${volume.name}`) : volume.name;
      const share = percentOf(volume) ?? 0;
      rows.push({
        label: t('system.volume', { name }),
        value: `${usage(volume)} · ${percent(share)}`,
        class: full(share),
      });
    }
  } else if (disk !== undefined) {
    rows.push({
      label: t('system.metric.disk'),
      value: [diskBytes && usage(diskBytes), percent(disk)].filter(Boolean).join(' · '),
      class: full(disk),
    });
  }

  if (own) {
    rows.push(
      {
        label: t('system.ownProcess'),
        value: [own.cpu !== undefined && percent(own.cpu), formatBytes(own.memory)].filter(Boolean).join(' · '),
      },
      { label: t('settings.storage.database'), value: formatBytes(own.database) },
      { label: t('settings.storage.media'), value: formatBytes(own.media) },
    );
  }

  if (device.value?.kind === 'oizo' && appStatus.value) {
    const { database, storage } = appStatus.value;
    const visits = formatNumber(database.visits);
    rows.push({
      label: t('nav.visits'),
      value: database.oldestVisit
        ? t('system.visitsSince', { visits, date: formatShortDay(database.oldestVisit) })
        : visits,
    });
    for (const folder of ['database', 'media', 'cache'] as const)
      rows.push({ label: t(`system.path.${folder}`), value: storage[folder], path: true });
  }

  // The frame rate and the detectors have their charts; a camera that had to reconnect is worth a line.
  for (const camera of cameras) {
    if (camera.reconnects)
      rows.push({
        label: t('system.camera', { name: camera.name }),
        value: t('system.reconnects', { count: camera.reconnects }),
      });
  }
  return rows;
});

// A device that reports again comes back: only one that stopped can be forgotten.
const forgettable = computed(() => device.value?.kind === 'agent' && !device.value.online);
const toast = useToast();
async function forget() {
  try {
    await $fetch(`/api/devices/${encodeURIComponent(id)}`, { method: 'DELETE' });
    // Out of the list, it sends back to the overview.
    devices.value = devices.value?.filter(item => item.id !== id);
  } catch {
    toast.add({ title: t('common.error'), color: 'error' });
  }
}
</script>
