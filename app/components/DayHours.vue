<template>
  <StackedBars :bars="bars" :caption="t('stats.visitsPerHour')" :bands="twilight" :marker="nowAt" />
</template>

<script setup lang="ts">
// A day hour by hour: one bar per clock hour, stacked by species, with the twilight tinted and a line at "now".
const props = defineProps<{
  hours: DayHour[];
  window: DayWindow;
  /** The color of each colored species; the others are gray. */
  colors: Map<number, string>;
  now: Date;
}>();

const t = useTranslate();
const { formatHour } = useFormat();

const HOUR = 3_600_000;

// One label per bar while they fit, fewer beyond.
const step = computed(() => (props.hours.length > 12 ? 3 : props.hours.length > 8 ? 2 : 1));
const bars = computed(() =>
  props.hours.map((hour, index) => ({
    key: hour.at.getTime(),
    label: index % step.value === 0 ? formatHour(hour.at.getHours()) : '',
    title: `${formatHour(hour.at.getHours())} · ${t('summary.visits', { count: hour.visits })}`,
    parts: hour.species.map(part => ({
      key: part.id ?? 'other',
      value: part.visits,
      color: (part.id !== null && props.colors.get(part.id)) || OTHER_COLOR,
    })),
  })),
);

/** Where an instant falls along the chart, in %; null outside of it. */
const position = (at: Date) => {
  const start = props.hours[0]?.at.getTime();
  if (start === undefined) return null;
  const ratio = (at.getTime() - start) / (props.hours.length * HOUR);
  return ratio < 0 || ratio > 1 ? null : 100 * ratio;
};

const twilight = computed(() => {
  const sunrise = props.window.sunrise && position(props.window.sunrise);
  const sunset = props.window.sunset && position(props.window.sunset);
  return [
    ...(sunrise ? [{ left: 0, width: sunrise }] : []),
    ...(sunset ? [{ left: sunset, width: 100 - sunset }] : []),
  ];
});
const nowAt = computed(() => (props.now < props.window.to ? position(props.now) : null));
</script>
