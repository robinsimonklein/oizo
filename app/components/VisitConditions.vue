<template>
  <section v-if="weather || sun" class="space-y-3">
    <h2 class="text-highlighted text-sm font-medium">{{ t('visit.conditions') }}</h2>
    <div class="grid items-center gap-x-8 gap-y-5 sm:grid-cols-2">
      <div v-if="weather" class="flex items-center gap-3">
        <UIcon v-if="sky" :name="skyDrawing(sky.kind, sun?.phase === 'night')" class="size-14 shrink-0" />
        <div class="min-w-0">
          <p v-if="weather.temperature !== null" class="text-highlighted text-3xl font-semibold tabular-nums">
            {{ formatTemperature(weather.temperature) }}
          </p>
          <p class="text-muted text-sm">
            {{ details }}
            <UTooltip v-if="stationSource" :text="stationSource.detail">
              <span class="text-dimmed"> · {{ t('weather.via', { source: stationSource.label }) }}</span>
            </UTooltip>
          </p>
        </div>
      </div>

      <template v-if="sun">
        <!-- Where the sun was on its course that day, when the site is placed; otherwise said in words. -->
        <SunArc
          v-if="day && place"
          :sunrise="day.sunrise"
          :sunset="day.sunset"
          :at="new Date(at)"
          :altitude="sunAltitude(new Date(at), place.latitude, place.longitude)"
        >
          {{ sunMomentLabel(sun) }}
        </SunArc>
        <p v-else class="text-default flex items-center gap-2 text-sm">
          <UIcon name="i-ph-sun-horizon" class="text-muted size-5 shrink-0" />
          {{ sunMomentLabel(sun) }}
        </p>
      </template>
    </div>
    <slot name="credit" />
  </section>
</template>

<script setup lang="ts">
// The weather and the sun when a visit began, drawn as on the today page: the sky in color, the sun on its arc.
const props = defineProps<{
  /** A shared link gives no station. */
  weather:
    | (Pick<Weather, 'temperature' | 'humidity' | 'windSpeed' | 'weatherCode'> & Partial<Pick<Weather, 'sources'>>)
    | null;
  sun: SunMoment | null;
  /** When the visit began. */
  at: string;
  /** The site's position, for the sun's course that day; a shared link may not give it. */
  place?: { latitude: number; longitude: number } | null;
}>();

const t = useTranslate();
const { formatList, formatPercent, formatTemperature, formatWind, sunMomentLabel } = useFormat();

const sky = computed(() => skyOf(props.weather?.weatherCode ?? null));
const day = computed(() => props.place && sunDay(new Date(props.at), props.place.latitude, props.place.longitude));

// The sky in words, then what was measured besides the temperature.
const details = computed(() => {
  const { windSpeed, humidity } = props.weather ?? {};
  return [
    sky.value && t(`weather.sky.${sky.value.kind}`),
    windSpeed != null && t('visit.wind', { speed: formatWind(windSpeed) }),
    humidity != null && t('visit.humidity', { value: formatPercent(humidity / 100) }),
  ]
    .filter(Boolean)
    .join(' · ');
});

// The site's station replaced some of Open-Meteo's values: a discreet mention, the fields in the tooltip.
const stationSource = computed(() => {
  const sources = Object.entries(props.weather?.sources ?? {});
  if (!sources.length) return null;
  const label = weatherSourceLabel(sources[0]![1]);
  const fields = formatList(sources.map(([field]) => t(`weather.fields.${field}`)));
  return { label, detail: t('weather.sourceDetail', { fields, source: label }) };
});
</script>
