<template>
  <section class="min-w-0 space-y-1">
    <header class="flex items-baseline justify-between gap-3">
      <h3 class="text-muted text-sm">{{ title }}</h3>
      <p v-if="now !== undefined" class="min-w-0 truncate text-sm tabular-nums">
        <span v-if="detail" class="text-muted">{{ detail }} · </span>
        <span class="text-base font-semibold" :class="tone">{{ format(now) }}</span>
      </p>
    </header>

    <UProgress v-if="gauge && now !== undefined" :model-value="now" :max="100" size="sm" :color="color" />
    <USkeleton v-if="plotted && status === 'loading'" class="h-28" />
    <template v-else-if="plotted && measured.length">
      <!-- An area has nothing to draw for a point alone: the first one is a dot. -->
      <UChart
        :type="measured.length < 2 ? 'line' : 'area'"
        points
        :data="rows"
        index="label"
        :categories="categories"
        :legend="categories.length > 1"
        :x-axis="false"
        :format="format"
        :transition="false"
        :height="96"
        :aria-label="t('system.historyAria', { metric: title, device })"
      />
      <p class="text-dimmed flex justify-between text-xs tabular-nums">
        <span>{{ rows[0]?.label }}</span>
        <span>{{ rows.at(-1)?.label }}</span>
      </p>
    </template>
    <p v-else-if="plotted" class="text-dimmed flex h-28 items-center text-xs">
      {{ t(status === 'failed' ? 'system.historyFailed' : 'system.noMeasure') }}
    </p>
  </section>
</template>

<script setup lang="ts">
const props = defineProps<{
  chart: DeviceChart;
  /** The device's series that belong to the chart. */
  series: DeviceSeries[];
  /** Where the reading of the history stands. */
  status: 'loading' | 'failed' | 'read';
  /** The device's name, for assistive technologies. */
  device: string;
  /** Latest value of the chart's first measure, when the device reports it. */
  now?: number;
  /** Span of the chart, one of `HISTORY_HOURS`. */
  hours: number;
  /** What goes next to the latest value. */
  detail?: string;
}>();

const t = useTranslate();
const { intlLocale, formatNumber, formatPercent, formatTemperature } = useFormat();

const FORMATS: Record<ChartUnit, (_value: number) => string> = {
  percent: value => formatPercent(value / 100),
  degrees: formatTemperature,
  milliseconds: value => t('system.milliseconds', { value: formatNumber(value, 1) }),
  fps: value => t('system.fps', { value: formatNumber(value, 1) }),
  count: value => formatNumber(value),
  plain: value => formatNumber(value, 1),
};
const format = computed(() => FORMATS[props.chart.unit]);

const nameOf = (name: string) => (name.startsWith('custom:') ? name.slice(7) : t(`system.metric.${name}`));
const title = computed(() => nameOf(props.chart.names[0]!));

const tone = computed(() => {
  const limits = props.chart.tone;
  if (!limits || props.now === undefined || props.now < limits[0]) return 'text-highlighted';
  return props.now < limits[1] ? 'text-warning' : 'text-error';
});
const color = computed(() =>
  tone.value === 'text-error' ? 'error' : tone.value === 'text-warning' ? 'warning' : 'primary',
);

// A slow measure is a gauge, and only over a week does it have a chart.
const gauge = computed(() => !!props.chart.slow);
const plotted = computed(() => !props.chart.slow || props.hours > 24);

// A series per measure, and per instance of it: the legend names the camera or the detector, not the measure.
const keyOf = (name: string, instance: string) => `${name}|${instance}`;
const categories = computed(() => {
  const several = props.series.length > 1;
  return props.series.map(({ name, instance }) => ({
    key: keyOf(name, instance),
    label: instance || (several ? nameOf(name) : title.value),
  }));
});

const measured = computed(() => [...new Set(props.series.flatMap(({ points }) => points.map(([at]) => at)))]);

const clock = useNow({ scheduler: update => useIntervalFn(update, 30_000) });
// The whole span whatever was measured: a chart that starts fills from the right, at its true scale.
const rows = computed(() => {
  const time = new Intl.DateTimeFormat(intlLocale.value, {
    ...(props.hours > 1 && { weekday: 'short' }),
    hour: '2-digit',
    minute: '2-digit',
  });
  const byTime = new Map<number, Record<string, number | string>>(
    chartTimes(measured.value, props.hours, clock.value.getTime()).map(at => [at, { label: time.format(at) }]),
  );
  for (const { name, instance, points } of props.series) {
    for (const [at, value] of points) {
      const row = byTime.get(at);
      if (row) row[keyOf(name, instance)] = value;
    }
  }
  return [...byTime.values()];
});
</script>
