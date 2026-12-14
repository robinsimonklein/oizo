<template>
  <div>
    <svg viewBox="0 0 240 52" class="w-full" aria-hidden="true">
      <!-- The light of the sky at dawn and dusk, rising from the horizon around the sun; it fades out on the edges. -->
      <template v-if="sky">
        <defs>
          <!-- A wide, flat glow along the horizon, warm low and bluer higher, then a round one around the sun. -->
          <radialGradient
            :id="`${id}-band`"
            gradientUnits="userSpaceOnUse"
            :cx="glow.x"
            cy="46"
            r="230"
            :gradientTransform="`translate(${glow.x} 46) scale(1 0.3) translate(${-glow.x} -46)`"
          >
            <stop
              v-for="stop in band"
              :key="stop.offset"
              :offset="stop.offset"
              :style="{ stopColor: stop.color, stopOpacity: stop.opacity }"
            />
          </radialGradient>
          <radialGradient :id="`${id}-glow`" gradientUnits="userSpaceOnUse" :cx="glow.x" :cy="glow.y" r="60">
            <stop
              v-for="stop in halo"
              :key="stop.offset"
              :offset="stop.offset"
              :style="{ stopColor: sky.horizon, stopOpacity: stop.opacity }"
            />
          </radialGradient>
          <linearGradient :id="`${id}-sides`">
            <stop
              v-for="stop in SIDES"
              :key="stop.offset"
              :offset="stop.offset"
              stop-color="white"
              :stop-opacity="stop.opacity"
            />
          </linearGradient>
          <linearGradient :id="`${id}-top`" x1="0" y1="0" x2="0" y2="1">
            <stop
              v-for="stop in TOP"
              :key="stop.offset"
              :offset="stop.offset"
              stop-color="white"
              :stop-opacity="stop.opacity"
            />
          </linearGradient>
          <mask :id="`${id}-sides-mask`" style="mask-type: alpha">
            <rect width="240" height="46" :fill="`url(#${id}-sides)`" />
          </mask>
          <mask :id="`${id}-top-mask`" style="mask-type: alpha">
            <rect width="240" height="46" :fill="`url(#${id}-top)`" />
          </mask>
        </defs>
        <g :mask="`url(#${id}-sides-mask)`">
          <g :mask="`url(#${id}-top-mask)`">
            <rect width="240" height="46" :fill="`url(#${id}-band)`" />
            <rect width="240" height="46" :fill="`url(#${id}-glow)`" />
          </g>
        </g>
      </template>
      <path
        d="M20 46 Q120 -34 220 46"
        fill="none"
        stroke="var(--ui-border-accented)"
        stroke-width="1.5"
        stroke-dasharray="3 4"
        stroke-linecap="round"
      />
      <line x1="0" y1="46" x2="240" y2="46" stroke="var(--ui-border-accented)" stroke-width="1" />
      <circle v-if="point" :cx="point.x" :cy="point.y" r="6" :style="{ fill: sunColor }" />
    </svg>
    <p class="text-muted mt-1 flex items-baseline justify-between gap-2 text-xs tabular-nums">
      <span
        ><span class="sr-only">{{ t('today.conditions.sunrise') }}</span> <TimeOfDay :at="sunrise"
      /></span>
      <span class="text-default text-center text-sm"><slot /></span>
      <span
        ><span class="sr-only">{{ t('today.conditions.sunset') }}</span> <TimeOfDay :at="sunset"
      /></span>
    </p>
  </div>
</template>

<script lang="ts">
// Every fade follows a smooth curve: where a linear one stops, the eye sees a lighter line.
const smoothstep = (t: number) => t * t * (3 - 2 * t);
const STEPS = Array.from({ length: 11 }, (_, i) => i / 10);

// Opaque inside, fading out over the outer tenth of each side.
const SIDES = [
  ...STEPS.map(t => ({ offset: t / 10, opacity: smoothstep(t) })),
  ...STEPS.map(t => ({ offset: 0.9 + t / 10, opacity: smoothstep(1 - t) })),
];
// Transparent at the top, opaque at the horizon.
const TOP = STEPS.map(t => ({ offset: t, opacity: smoothstep(t) }));
</script>

<script setup lang="ts">
// The sun on its arc from sunrise to sunset, at a given moment (none at night), with what to say about it under. Around
// sunrise and sunset, the sky lights up from the horizon as the sun's height says.
const props = defineProps<{
  sunrise: Date;
  sunset: Date;
  at: Date;
  /** How high the sun is at `at`, in degrees (negative below the horizon). */
  altitude: number;
}>();

const t = useTranslate();
const id = useId();

const point = computed(() => {
  const progress = (props.at.getTime() - props.sunrise.getTime()) / (props.sunset.getTime() - props.sunrise.getTime());
  if (progress < 0 || progress > 1) return null;
  // The point of the drawn curve at `progress`.
  return { x: 20 + 200 * progress, y: 46 - 160 * progress * (1 - progress) };
});

// Morning until the sun is at its highest, halfway through its course.
const morning = computed(() => 2 * props.at.getTime() < props.sunrise.getTime() + props.sunset.getTime());
const sky = computed(() => skyLight(props.altitude, morning.value));

// The light comes from the sun, or from where it will rise or has set while it is under the horizon.
const glow = computed(() => point.value ?? { x: props.at < props.sunrise ? 20 : 220, y: 46 });

const mix = (from: string, to: string, share: number) => {
  const percent = Math.round(share * 100);
  return percent ? `color-mix(in oklab, ${from}, ${to} ${percent}%)` : from;
};

// Along the horizon: its color low, the middle one a little higher, the sky's higher up, fading out smoothly.
const band = computed(() => {
  if (!sky.value) return [];
  const { horizon, middle, upper, strength } = sky.value;
  return STEPS.map(offset => ({
    offset,
    color: offset <= 0.3 ? mix(horizon, middle, offset / 0.3) : mix(middle, upper, Math.min(1, (offset - 0.3) / 0.35)),
    opacity: 0.7 * strength * (1 - smoothstep(offset)),
  }));
});

// Around the sun: a gaussian glow.
const halo = computed(() => {
  const strength = sky.value?.strength ?? 0;
  const edge = Math.exp(-4.5);
  return STEPS.map(offset => ({
    offset,
    opacity: (strength * (Math.exp(-4.5 * offset * offset) - edge)) / (1 - edge),
  }));
});

// The sun deepens toward orange as it nears the horizon.
const sunColor = computed(() => {
  const low = Math.round(Math.min(1, Math.max(0, 1 - props.altitude / 8)) * 60);
  return low ? `color-mix(in oklab, var(--sun), var(--sun-low) ${low}%)` : 'var(--sun)';
});
</script>
