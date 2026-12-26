<template>
  <section
    class="border-default detail:gap-4 detail:p-4 flex flex-col justify-between gap-3 rounded-lg border px-4 py-3"
    :aria-label="t('today.conditions.title', { site: site.name })"
  >
    <template v-if="weather">
      <div class="flex items-center gap-3">
        <UIcon v-if="sky" :name="skyDrawing(sky.kind, night)" class="detail:size-16 size-12 shrink-0" />
        <!-- Under the camera, the temperature and the sky share a line; next to it, there is room for one each. -->
        <div class="detail:block flex min-w-0 flex-wrap items-baseline gap-x-2">
          <p
            v-if="weather.temperature !== null"
            class="text-highlighted detail:text-3xl text-2xl font-semibold tabular-nums"
          >
            {{ formatTemperature(weather.temperature) }}
          </p>
          <p class="text-muted text-sm">
            <template v-if="sky">{{ t(`weather.sky.${sky.kind}`) }}</template>
            <UTooltip v-if="stationSource" :text="stationSource.detail">
              <span class="text-dimmed"> · {{ t('weather.via', { source: stationSource.label }) }}</span>
            </UTooltip>
          </p>
          <UTooltip v-if="seasonal" :text="seasonal.detail">
            <p class="text-muted mt-0.5 flex w-full items-center gap-1 text-sm">
              <UIcon :name="seasonal.icon" class="size-4 shrink-0" />{{ seasonal.label }}
            </p>
          </UTooltip>
        </div>
      </div>

      <dl class="border-default detail:border-t detail:pt-4 grid grid-cols-3 gap-3">
        <div v-for="fact in facts" :key="fact.label" class="flex flex-col-reverse">
          <dd class="text-highlighted font-semibold tabular-nums">{{ fact.value }}</dd>
          <dt class="text-muted text-xs">{{ fact.label }}</dt>
        </div>
      </dl>
    </template>

    <SunArc
      v-if="sun"
      :sunrise="sun.sunrise"
      :sunset="sun.sunset"
      :at="now"
      :altitude="sunAltitude(now, site.latitude, site.longitude)"
      :class="{ 'border-default detail:border-t detail:pt-4': weather }"
    >
      {{ sun.label }}
    </SunArc>
  </section>
</template>

<script setup lang="ts">
// A placed site right now: the sky, what its station or Open-Meteo measures, and where the sun is in its course. Tighter
// under the camera (phone, tablet) than next to it, where it is as tall as the image.
const props = defineProps<{
  site: { name: string; latitude: number; longitude: number };
  weather: Weather | null;
  /** Rain since midnight, in mm. */
  rainfall: number | null;
  /** Today compared with the site's seasonal normal. */
  normal?: DayNormal | null;
  now: Date;
}>();

const t = useTranslate();
const { formatList, formatPercent, formatRainfall, formatTemperature, formatWind, sunMomentLabel } = useFormat();

const today = computed(() => sunDay(props.now, props.site.latitude, props.site.longitude));
const night = computed(() => !!today.value && (props.now < today.value.sunrise || props.now >= today.value.sunset));
const sky = computed(() => skyOf(props.weather?.weatherCode ?? null));

const facts = computed(() => {
  const { windSpeed, humidity } = props.weather ?? {};
  return [
    { label: t('today.conditions.wind'), value: windSpeed == null ? '–' : formatWind(windSpeed) },
    { label: t('today.conditions.humidity'), value: humidity == null ? '–' : formatPercent(humidity / 100) },
    { label: t('today.conditions.rain'), value: props.rainfall === null ? '–' : formatRainfall(props.rainfall) },
  ];
});

// Today against the seasonal normal: the day's mean (Open-Meteo, the forecast included) and that of the date.
const seasonal = computed(() => {
  if (!props.normal) return null;
  const { temperature, normal } = props.normal;
  const gap = temperature - normal;
  const kind = anomalyKind(gap);
  return {
    label: t(`weather.normal.${kind}`, { gap: formatTemperature(Math.abs(gap)) }),
    detail: t('weather.normal.detail', {
      mean: formatTemperature(temperature),
      normal: formatTemperature(normal),
      from: NORMAL_PERIOD.from,
      to: NORMAL_PERIOD.to,
    }),
    icon: { below: 'i-ph-thermometer-cold', above: 'i-ph-thermometer-hot', near: 'i-ph-thermometer-simple' }[kind],
  };
});

// The site's station replaced some of Open-Meteo's values: a discreet mention, the fields in the tooltip.
const stationSource = computed(() => {
  const sources = Object.entries(props.weather?.sources ?? {});
  if (!sources.length) return null;
  const label = weatherSourceLabel(sources[0]![1]);
  const fields = formatList(sources.map(([field]) => t(`weather.fields.${field}`)));
  return { label, detail: t('weather.sourceDetail', { fields, source: label }) };
});

// The sun on its arc from sunrise to sunset, and where it is in its course (`sunMoment`): since it rose, then from the
// middle of the day until it sets; since it set, then from the middle of the night until it rises again.
const sun = computed(() => {
  if (!today.value) return null;
  const { sunrise, sunset } = today.value;
  const moment = sunMoment(props.now, props.site.latitude, props.site.longitude);
  return { sunrise, sunset, label: moment ? sunMomentLabel({ ...moment, minutes: Math.max(1, moment.minutes) }) : '' };
});
</script>
