<template>
  <section
    class="border-default flex flex-col justify-between gap-4 rounded-lg border p-4"
    :aria-label="t('today.conditions.title', { site: site.name })"
  >
    <template v-if="weather">
      <div class="flex items-center gap-3">
        <UIcon v-if="sky" :name="skyDrawing(sky.kind, night)" class="size-16 shrink-0" />
        <div class="min-w-0">
          <p v-if="weather.temperature !== null" class="text-highlighted text-3xl font-semibold tabular-nums">
            {{ formatTemperature(weather.temperature) }}
          </p>
          <p class="text-muted text-sm">
            <template v-if="sky">{{ t(`weather.sky.${sky.kind}`) }}</template>
            <UTooltip v-if="stationSource" :text="stationSource.detail">
              <span class="text-dimmed"> · {{ t('weather.via', { source: stationSource.label }) }}</span>
            </UTooltip>
          </p>
        </div>
      </div>

      <dl class="border-default grid grid-cols-3 gap-3 border-t pt-4">
        <div v-for="fact in facts" :key="fact.label" class="flex flex-col-reverse">
          <dd class="text-highlighted font-semibold tabular-nums">{{ fact.value }}</dd>
          <dt class="text-muted text-xs">{{ fact.label }}</dt>
        </div>
      </dl>
    </template>

    <div v-if="sun" :class="{ 'border-default border-t pt-4': weather }">
      <svg viewBox="0 0 240 52" class="w-full" aria-hidden="true">
        <path
          d="M20 46 Q120 -34 220 46"
          fill="none"
          stroke="var(--ui-border-accented)"
          stroke-width="1.5"
          stroke-dasharray="3 4"
          stroke-linecap="round"
        />
        <line x1="0" y1="46" x2="240" y2="46" stroke="var(--ui-border-accented)" stroke-width="1" />
        <circle v-if="sun.progress !== null" :cx="sun.x" :cy="sun.y" r="6" fill="var(--sun)" />
      </svg>
      <p class="text-muted mt-1 flex items-baseline justify-between gap-2 text-xs tabular-nums">
        <span
          ><span class="sr-only">{{ t('today.conditions.sunrise') }}</span> <TimeOfDay :at="sun.sunrise"
        /></span>
        <span class="text-default text-center text-sm">{{ sun.next }}</span>
        <span
          ><span class="sr-only">{{ t('today.conditions.sunset') }}</span> <TimeOfDay :at="sun.sunset"
        /></span>
      </p>
    </div>
  </section>
</template>

<script setup lang="ts">
// A placed site right now: the sky, what its station or Open-Meteo measures, and where the sun is in its course.
const props = defineProps<{
  site: { name: string; latitude: number; longitude: number };
  weather: Weather | null;
  /** Rain since midnight, in mm. */
  rainfall: number | null;
  now: Date;
}>();

const t = useTranslate();
const { formatGap, formatList, formatPercent, formatRainfall, formatTemperature, formatWind } = useFormat();

const MINUTE = 60_000;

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

// The site's station replaced some of Open-Meteo's values: a discreet mention, the fields in the tooltip.
const stationSource = computed(() => {
  const sources = Object.entries(props.weather?.sources ?? {});
  if (!sources.length) return null;
  const label = weatherSourceLabel(sources[0]![1]);
  const fields = formatList(sources.map(([field]) => t(`weather.fields.${field}`)));
  return { label, detail: t('weather.sourceDetail', { fields, source: label }) };
});

// The sun on its arc from sunrise to sunset, and how long until it sets, or rises again.
const sun = computed(() => {
  if (!today.value) return null;
  const { sunrise, sunset } = today.value;
  const gap = (until: Date) => formatGap(Math.max(1, Math.round((until.getTime() - props.now.getTime()) / MINUTE)));

  if (night.value) {
    const tomorrow = new Date(props.now.getTime() + 24 * 60 * MINUTE);
    const next = props.now < sunrise ? sunrise : sunDay(tomorrow, props.site.latitude, props.site.longitude)?.sunrise;
    return {
      sunrise,
      sunset,
      progress: null,
      x: 0,
      y: 0,
      next: next ? t('sun.before.sunrise', { gap: gap(next) }) : '',
    };
  }
  const progress = (props.now.getTime() - sunrise.getTime()) / (sunset.getTime() - sunrise.getTime());
  return {
    sunrise,
    sunset,
    progress,
    // The point of the drawn curve at `progress`.
    x: 20 + 200 * progress,
    y: 46 - 160 * progress * (1 - progress),
    next: t('sun.before.sunset', { gap: gap(sunset) }),
  };
});
</script>
