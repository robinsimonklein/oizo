<template>
  <section class="border-default space-y-4 rounded-lg border p-4">
    <header class="flex items-start gap-3">
      <UIcon :name="icon" class="text-muted mt-0.5 size-5 shrink-0" />
      <div class="min-w-0 grow">
        <h2 class="text-highlighted truncate text-sm font-medium">{{ device.name }}</h2>
        <p class="text-muted text-sm">
          {{ t(`system.kind.${device.kind}`) }}
          <template v-if="!device.online">
            ·
            <i18n-t keypath="system.lastReport" scope="global" tag="span">
              <template #time><NuxtTime :datetime="device.lastSeenAt" :locale="intlLocale" relative /></template>
            </i18n-t>
          </template>
        </p>
      </div>
      <UBadge
        :label="t(device.online ? 'system.online' : 'system.offline')"
        :color="device.online ? 'success' : 'warning'"
        variant="subtle"
        size="sm"
      />
      <UTooltip v-if="forgettable" :text="t('system.forget')">
        <UButton
          icon="i-ph-trash"
          color="neutral"
          variant="ghost"
          size="xs"
          :aria-label="t('system.forget')"
          loading-auto
          @click="forget"
        />
      </UTooltip>
    </header>

    <p v-if="!charts.length" class="text-muted text-sm">{{ t('system.noMeasure') }}</p>
    <div v-else class="grid gap-x-6 gap-y-5 sm:grid-cols-2">
      <DeviceMetricChart
        v-for="chart in charts"
        :key="chart.id"
        :chart="chart"
        :series="seriesOf(chart)"
        :status="status"
        :device="device.name"
        :now="current.get(keyOf(chart.names[0]!, ''))"
        :hours="hours"
        :detail="detail(chart)"
      />
    </div>

    <dl v-if="facts.length" class="border-default border-t pt-3 text-sm">
      <div v-for="fact in facts" :key="fact.label" class="flex justify-between gap-4 py-0.5">
        <dt class="text-muted min-w-0 truncate">{{ fact.label }}</dt>
        <dd class="text-default shrink-0 tabular-nums">{{ fact.value }}</dd>
      </div>
    </dl>
  </section>
</template>

<script setup lang="ts">
const props = defineProps<{
  device: Device;
  /** Span of the charts, one of `HISTORY_HOURS`. */
  hours: number;
}>();
const emit = defineEmits<{ forgotten: [] }>();

const t = useTranslate();
const { intlLocale, formatBytes, formatPercent, formatUptime } = useFormat();

const icon = computed(
  () => ({ oizo: 'i-ph-hard-drives', frigate: 'i-ph-video-camera', agent: 'i-ph-cpu' })[props.device.kind],
);

// A device that reports again comes back: only one that stopped can be forgotten.
const forgettable = computed(() => props.device.kind === 'agent' && !props.device.online);

const { history, status } = useDeviceHistory(
  () => props.device,
  () => props.hours,
);

const keyOf = (name: string, instance: string) => `${name}|${instance}`;
// What the device says now, by measure and instance.
const current = computed(
  () => new Map(metricsOf(props.device.report).map(({ name, instance, value }) => [keyOf(name, instance), value])),
);

// Measures with a value now or a history: what a device stopped saying still has its curve.
const charts = computed(() =>
  chartsFor([
    ...(history.value ?? []).filter(item => item.points.length).map(item => item.name),
    ...metricsOf(props.device.report).map(item => item.name),
  ]),
);
const seriesOf = (chart: DeviceChart) => (history.value ?? []).filter(item => chart.names.includes(item.name));

const usage = ({ used, total }: Usage) => t('system.usage', { used: formatBytes(used), total: formatBytes(total) });
const percent = (value: number) => formatPercent(value / 100);
const detail = (chart: DeviceChart) => {
  const { memoryBytes, diskBytes } = props.device.report;
  const bytes = chart.id === 'memory' ? memoryBytes : chart.id === 'disk' ? diskBytes : undefined;
  return bytes && usage(bytes);
};

const facts = computed(() => {
  const { report, kind } = props.device;
  const rows: { label: string; value: string }[] = [];

  if (report.version) rows.push({ label: t('system.version'), value: report.version });
  if (report.uptime !== undefined) rows.push({ label: t('system.uptime'), value: formatUptime(report.uptime) });

  if (report.own) {
    const { cpu, memory, database, media } = report.own;
    rows.push({
      label: t('system.ownProcess'),
      value: [cpu !== undefined && percent(cpu), formatBytes(memory)].filter(Boolean).join(' · '),
    });
    rows.push({ label: t('settings.storage.database'), value: formatBytes(database) });
    rows.push({ label: t('settings.storage.media'), value: formatBytes(media) });
  }

  // A single disk is already the chart above.
  const volumes = report.volumes ?? [];
  if (volumes.length > 1) {
    for (const volume of volumes) {
      rows.push({
        label: t('system.volume', { name: kind === 'oizo' ? t(`system.folder.${volume.name}`) : volume.name }),
        value: usage(volume),
      });
    }
  }

  // The frame rate and the detectors have their charts; a camera that had to reconnect is worth a line.
  for (const camera of report.cameras ?? []) {
    if (camera.reconnects)
      rows.push({
        label: t('system.camera', { name: camera.name }),
        value: t('system.reconnects', { count: camera.reconnects }),
      });
  }
  return rows;
});

const toast = useToast();
async function forget() {
  try {
    await $fetch(`/api/devices/${encodeURIComponent(props.device.id)}`, { method: 'DELETE' });
    emit('forgotten');
  } catch {
    toast.add({ title: t('common.error'), color: 'error' });
  }
}
</script>
