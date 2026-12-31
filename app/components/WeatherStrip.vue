<template>
  <NuxtLink
    to="/weather"
    class="hover:border-accented text-default flex h-13.5 items-center gap-2 rounded-xl border ps-2 pe-3 text-sm transition-colors"
    :class="light ? 'border-(--ui-text-highlighted)/8' : 'border-default'"
    :style="light"
    :aria-label="label"
    data-weather-strip
  >
    <UIcon v-if="sky" :name="skyDrawing(sky.kind, night)" class="size-9.5 shrink-0" />
    <UIcon v-else name="i-ph-sun-horizon" class="text-toned ms-2 size-5 shrink-0" />
    <span v-if="weather && weather.temperature !== null" class="text-highlighted text-[1.0625rem] font-semibold">
      {{ formatTemperature(weather.temperature) }}
    </span>
    <span class="min-w-0 grow truncate">{{ sky ? t(`weather.sky.${sky.kind}`) : t('weather.title') }}</span>
    <template v-if="sun">
      <UIcon name="i-ph-sun-horizon" class="text-toned size-4.5 shrink-0" />
      <TimeOfDay :at="sun.at" class="tabular-nums" />
    </template>
    <template v-else-if="weather && weather.windSpeed !== null">
      <UIcon name="i-ph-wind" class="text-toned size-4.5 shrink-0" />
      <span class="tabular-nums">{{ formatWind(weather.windSpeed) }}</span>
    </template>
    <UIcon name="i-ph-caret-right" class="text-toned size-4 shrink-0" />
  </NuxtLink>
</template>

<script setup lang="ts">
// The weather of a placed site in one line, leading to its page. At dawn and dusk, it takes the colors of the sky, and
// the time of the sunrise or sunset replaces the wind.
const props = defineProps<{
  site: { latitude: number; longitude: number };
  weather: Weather | null;
  now: Date;
}>();

const t = useTranslate();
const { formatTemperature, formatTime, formatWind } = useFormat();

const sky = computed(() => skyOf(props.weather?.weatherCode ?? null));
const day = computed(() => sunDay(props.now, props.site.latitude, props.site.longitude));
const night = computed(() => !!day.value && (props.now < day.value.sunrise || props.now >= day.value.sunset));
const twilight = computed(() => twilightAt(props.now, props.site));

const sun = computed(() => {
  if (!twilight.value || !day.value) return null;
  return twilight.value === 'dawn'
    ? { at: day.value.sunrise, label: t('today.conditions.sunrise') }
    : { at: day.value.sunset, label: t('today.conditions.sunset') };
});

// Pastel, from the side of the sun: the east on the left, the west on the right.
const veil = (color: string, percent: number) => `color-mix(in oklab, var(--sky-${color}) ${percent}%, transparent)`;
const light = computed(() => {
  if (!twilight.value) return undefined;
  const [angle, near, middle, far] =
    twilight.value === 'dawn'
      ? ['100deg', veil('amber', 42), veil('rose', 26), veil('blue', 20)]
      : ['260deg', veil('ember', 36), veil('rose', 20), veil('night', 22)];
  return { background: `linear-gradient(${angle}, ${near}, ${middle} 43%, ${far}) border-box` };
});

// All of it in words, as a link is read by its name alone.
const label = computed(() =>
  [
    t('weather.title'),
    props.weather?.temperature != null && formatTemperature(props.weather.temperature),
    sky.value && t(`weather.sky.${sky.value.kind}`),
    sun.value
      ? `${sun.value.label} ${formatTime(sun.value.at)}`
      : props.weather?.windSpeed != null && `${t('today.conditions.wind')} ${formatWind(props.weather.windSpeed)}`,
  ]
    .filter(Boolean)
    .join(', '),
);
</script>
