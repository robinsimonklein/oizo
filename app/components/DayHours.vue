<template>
  <figure>
    <figcaption class="sr-only">{{ t('stats.visitsPerHour') }}</figcaption>
    <div class="relative">
      <!-- Twilight: before sunrise and after sunset. -->
      <div
        v-for="band in twilight"
        :key="band.left"
        class="bg-muted absolute inset-y-0 rounded-sm"
        :style="{ left: `${band.left}%`, width: `${band.width}%` }"
      />
      <ol class="border-default relative flex h-28 items-end gap-1 border-b">
        <li
          v-for="hour in hours"
          :key="hour.at.getTime()"
          class="flex h-full min-w-0 flex-1 flex-col-reverse"
          :title="`${formatHour(hour.at.getHours())} · ${t('summary.visits', { count: hour.visits })}`"
        >
          <span class="sr-only">
            {{ formatHour(hour.at.getHours()) }}: {{ t('summary.visits', { count: hour.visits }) }}
          </span>
          <div
            v-for="(part, index) in hour.species"
            :key="part.id ?? 'other'"
            class="w-full"
            :class="{ 'rounded-t-sm': index === hour.species.length - 1 }"
            :style="{
              height: `${(100 * part.visits) / max}%`,
              background: (part.id !== null && colors.get(part.id)) || OTHER_COLOR,
            }"
          />
        </li>
      </ol>
      <div
        v-if="nowAt !== null"
        class="border-primary absolute inset-y-0 border-l border-dashed"
        :style="{ left: `${nowAt}%` }"
      />
    </div>
    <div class="text-muted mt-1 flex gap-1 text-xs tabular-nums" aria-hidden="true">
      <span v-for="(hour, index) in hours" :key="hour.at.getTime()" class="min-w-0 flex-1 whitespace-nowrap">
        <template v-if="index % step === 0">{{ formatHour(hour.at.getHours()) }}</template>
      </span>
    </div>
  </figure>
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

const max = computed(() => Math.max(1, ...props.hours.map(hour => hour.visits)));
// One label per bar while they fit, fewer beyond.
const step = computed(() => (props.hours.length > 12 ? 3 : props.hours.length > 8 ? 2 : 1));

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
