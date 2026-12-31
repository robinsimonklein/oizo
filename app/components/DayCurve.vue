<template>
  <figure ref="frame" class="relative h-43">
    <figcaption class="sr-only">{{ caption }}</figcaption>
    <svg v-if="width" :width="width" :height="HEIGHT" class="absolute inset-0" aria-hidden="true">
      <defs>
        <clipPath :id="`${id}-past`"><rect :width="Math.max(0, nowX)" :height="HEIGHT" /></clipPath>
        <clipPath :id="`${id}-next`"><rect :x="nowX" :width="Math.max(0, width - nowX)" :height="HEIGHT" /></clipPath>
      </defs>
      <!-- Solid until now, dashed for the forecast. -->
      <g :clip-path="`url(#${id}-past)`">
        <path :d="`${curve.path}L${right} ${BASE}L${left} ${BASE}Z`" fill="var(--sun)" fill-opacity="0.16" />
        <path :d="curve.path" fill="none" stroke="var(--sun)" stroke-width="2.5" stroke-linecap="round" />
      </g>
      <path
        :d="curve.path"
        :clip-path="`url(#${id}-next)`"
        fill="none"
        stroke="var(--sun)"
        stroke-width="2"
        stroke-dasharray="2 6"
        stroke-linecap="round"
      />
      <line x1="0" :x2="width" :y1="BASE" :y2="BASE" stroke="var(--ui-border)" />
      <circle
        v-if="nowX > left && nowX < right"
        :cx="nowX"
        :cy="curve.at(nowX)"
        r="5"
        fill="var(--ui-bg)"
        stroke="var(--sun)"
        stroke-width="2.5"
      />
      <text
        v-for="tick in ticks"
        :key="tick.x"
        :x="tick.x"
        :y="HEIGHT - 5"
        text-anchor="middle"
        class="fill-(--ui-text-muted) text-xs"
      >
        {{ tick.label }}
      </text>
      <text
        :x="peak.x"
        :y="peak.y"
        text-anchor="middle"
        class="fill-(--ui-text-highlighted) text-[0.8125rem] font-semibold"
      >
        {{ peak.label }}
      </text>
    </svg>
    <!-- The birds, just above the curve at the time they came. -->
    <span
      v-for="mark in marks"
      :key="mark.at.getTime()"
      class="absolute size-7"
      :style="{ left: `${mark.x - PORTRAIT / 2}px`, top: `${mark.y}px` }"
      :title="mark.title"
      data-bird
    >
      <span class="block size-full overflow-hidden rounded-full">
        <VisitThumbnail :detection-id="mark.coverId" fill />
      </span>
      <span class="sr-only">{{ mark.title }}</span>
      <span
        v-if="mark.visits > 1"
        class="text-inverted absolute -top-1.5 -right-1.5 min-w-4 rounded-full bg-(--ui-text-highlighted) px-1 text-center text-[0.625rem] leading-4 font-semibold tabular-nums"
        aria-hidden="true"
      >
        {{ mark.visits }}
      </span>
    </span>
  </figure>
</template>

<script setup lang="ts">
// The temperature of a day, hour by hour, with its birds along it.
const props = defineProps<{
  hours: { at: Date; temperature: number }[];
  visits: Visit[];
  now: Date;
}>();

const t = useTranslate();
const { formatDegrees, formatHour, formatTemperature, formatTime } = useFormat();
const id = useId();

const HEIGHT = 172;
/** Where the curve stands: room above for the birds and the highest temperature, then the hours under its base. */
const TOP = 56;
const LOW = 128;
const BASE = 146;
const PORTRAIT = 28;
const SIDE = 16;
/** A day that hardly changes stays nearly flat: at least this many degrees from top to bottom. */
const LEAST_SPAN = 3;

// Drawn at its real size: the texts and the birds do not stretch with it.
const frame = useTemplateRef('frame');
const { width } = useElementSize(frame);

const start = computed(() => props.hours[0]!.at.getTime());
const end = computed(() => props.hours.at(-1)!.at.getTime());
const left = SIDE;
const right = computed(() => width.value - SIDE);
const xOf = (at: Date) => left + ((right.value - left) * (at.getTime() - start.value)) / (end.value - start.value);

const temperatures = computed(() => props.hours.map(hour => hour.temperature));
const min = computed(() => Math.min(...temperatures.value));
const max = computed(() => Math.max(...temperatures.value));
const yOf = (temperature: number) => {
  const span = Math.max(LEAST_SPAN, max.value - min.value);
  const middle = (max.value + min.value) / 2;
  return LOW - ((LOW - TOP) * (temperature - middle + span / 2)) / span;
};

const curve = computed(() =>
  smoothCurve(props.hours.map(({ at, temperature }) => ({ x: xOf(at), y: yOf(temperature) }))),
);
const nowX = computed(() => Math.min(width.value, Math.max(0, xOf(props.now))));

const ticks = computed(() => {
  // As many as fit, on hours of the same step.
  const step = [1, 2, 3, 4, 6].find(value => (width.value * value) / props.hours.length >= 46) ?? 6;
  return props.hours.flatMap(({ at }, index) =>
    index % step ? [] : [{ x: xOf(at), label: formatHour(at.getHours()) }],
  );
});

const marks = computed(() => {
  if (!width.value) return [];
  const gap = ((PORTRAIT + 6) * (end.value - start.value)) / (right.value - left);
  return birdMarks(visitsBetween(props.visits, new Date(start.value), new Date(end.value)), gap).map(mark => {
    const x = xOf(mark.at);
    const names = mark.species.map(({ name }) => name).join(', ') || t('visit.unknownSpecies');
    // Above the curve all along its width, even where the curve is steep.
    const y = Math.min(...[-1, 0, 1].map(side => curve.value.at(x + (side * PORTRAIT) / 2))) - PORTRAIT - 6;
    return { ...mark, x, y, title: `${formatTime(mark.at)} · ${names}` };
  });
});

// The highest temperature, above the curve; under it where a bird already stands.
const peak = computed(() => {
  const hour = props.hours.find(({ temperature }) => temperature === max.value)!;
  const x = xOf(hour.at);
  const y = curve.value.at(x);
  const taken = marks.value.some(mark => Math.abs(mark.x - x) < PORTRAIT);
  return { x, y: taken ? y + 22 : y - 12, label: formatDegrees(max.value) };
});

const caption = computed(() =>
  t('weather.curveLabel', { min: formatTemperature(min.value), max: formatTemperature(max.value) }),
);
</script>
