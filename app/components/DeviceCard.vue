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
          icon="i-lucide-trash-2"
          color="neutral"
          variant="ghost"
          size="xs"
          :aria-label="t('system.forget')"
          loading-auto
          @click="forget"
        />
      </UTooltip>
    </header>

    <p v-if="!metrics.length" class="text-muted text-sm">{{ t('system.noMeasure') }}</p>
    <div v-else class="grid gap-x-6 gap-y-5 sm:grid-cols-2">
      <section v-for="metric in metrics" :key="metric.key" class="min-w-0 space-y-1">
        <header class="flex items-baseline justify-between gap-3">
          <h3 class="text-muted text-sm">{{ metric.label }}</h3>
          <p class="min-w-0 truncate text-sm tabular-nums">
            <span v-if="metric.detail" class="text-muted">{{ metric.detail }} · </span>
            <span class="text-base font-semibold" :class="metric.tone">{{ metric.value ?? '–' }}</span>
          </p>
        </header>
        <UChart
          v-if="metric.data.length > 1"
          type="area"
          :data="metric.data"
          index="label"
          :categories="[{ key: 'value', label: metric.label }]"
          :legend="false"
          :x-axis="false"
          :format="metric.format"
          :transition="false"
          :height="96"
          :aria-label="t('system.historyAria', { metric: metric.label, device: device.name })"
        />
        <p v-else class="text-dimmed flex h-24 items-center text-xs">{{ t('system.noHistory') }}</p>
      </section>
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
const { intlLocale, formatBytes, formatNumber, formatPercent, formatTemperature, formatUptime } = useFormat();

const icon = computed(
  () => ({ oizo: 'i-lucide-server', frigate: 'i-lucide-cctv', agent: 'i-lucide-cpu' })[props.device.kind],
);

// A device that reports again comes back: only one that stopped can be forgotten.
const forgettable = computed(() => props.device.kind === 'agent' && !props.device.online);

const { data: samples } = useFetch<DeviceSample[]>(
  () => `/api/devices/${encodeURIComponent(props.device.id)}/samples`,
  {
    query: { hours: () => props.hours },
    server: false,
  },
);

// Each report that comes in live adds its point, without asking for the history again. Within a slice that already
// has its point, the chart waits for the next one.
watch(
  () => props.device.lastSeenAt,
  seenAt => {
    const rows = samples.value;
    if (!rows) return;
    const slice = historySlice(props.hours);
    const time = Math.floor(new Date(seenAt).getTime() / slice) * slice;
    if (rows.length && rows.at(-1)!.time >= time) return;

    const { cpu = null, memory = null, disk = null, temperature = null } = props.device.report;
    const start = time - props.hours * 3600_000;
    samples.value = [...rows.filter(row => row.time >= start), { time, cpu, memory, disk, temperature }];
  },
);

const usage = ({ used, total }: Usage) => t('system.usage', { used: formatBytes(used), total: formatBytes(total) });
const percent = (value: number) => formatPercent(value / 100);
const tone = (value: number | undefined, warning: number, error: number) =>
  value === undefined || value < warning ? 'text-highlighted' : value < error ? 'text-warning' : 'text-error';

const metrics = computed(() => {
  const { cpu, memory, disk, temperature, memoryBytes, diskBytes } = props.device.report;
  const rows = samples.value ?? [];
  const time = new Intl.DateTimeFormat(intlLocale.value, {
    ...(props.hours > 24 && { weekday: 'short' }),
    hour: '2-digit',
    minute: '2-digit',
  });
  const labels = rows.map(row => time.format(row.time));

  type Metric = {
    key: 'cpu' | 'memory' | 'disk' | 'temperature';
    label: string;
    format: (_value: number) => string;
    now?: number;
    tone: string;
    detail?: string;
  };
  const list: Metric[] = [
    { key: 'cpu', label: t('system.cpu'), format: percent, now: cpu, tone: tone(cpu, 80, 95) },
    {
      key: 'memory',
      label: t('system.memory'),
      format: percent,
      now: memory,
      tone: tone(memory, 85, 95),
      detail: memoryBytes && usage(memoryBytes),
    },
    {
      key: 'disk',
      label: t('system.disk'),
      format: percent,
      now: disk,
      tone: tone(disk, 80, 92),
      detail: diskBytes && usage(diskBytes),
    },
    // A Raspberry Pi slows itself down from 80 °C.
    {
      key: 'temperature',
      label: t('system.temperature'),
      format: formatTemperature,
      now: temperature,
      tone: tone(temperature, 70, 80),
    },
  ];

  return list
    .map(metric => ({
      ...metric,
      value: metric.now === undefined ? undefined : metric.format(metric.now),
      data: rows.flatMap((row, index) => {
        const value = row[metric.key];
        return value === null ? [] : [{ label: labels[index]!, value: Math.round(value * 10) / 10 }];
      }),
    }))
    .filter(metric => metric.now !== undefined || metric.data.length > 1);
});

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

  for (const detector of report.detectors ?? []) {
    const parts = [
      detector.inferenceSpeed !== undefined &&
        t('system.milliseconds', { value: formatNumber(detector.inferenceSpeed, 1) }),
      detector.temperature !== undefined && formatTemperature(detector.temperature),
    ].filter(Boolean);
    if (parts.length) rows.push({ label: t('system.detector', { name: detector.name }), value: parts.join(' · ') });
  }
  for (const gpu of report.gpus ?? []) {
    const parts = [
      gpu.usage !== undefined && percent(gpu.usage),
      gpu.temperature !== undefined && formatTemperature(gpu.temperature),
    ].filter(Boolean);
    if (parts.length) rows.push({ label: gpu.name, value: parts.join(' · ') });
  }
  for (const camera of report.cameras ?? []) {
    rows.push({
      label: t('system.camera', { name: camera.name }),
      value: [
        t('system.fps', { value: formatNumber(camera.fps, 1) }),
        !!camera.reconnects && t('system.reconnects', { count: camera.reconnects }),
      ]
        .filter(Boolean)
        .join(' · '),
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
