<template>
  <!-- The gaps between tiles show the background as their borders, whatever the number of tiles. -->
  <dl
    class="border-default [&>div]:bg-default grid grid-cols-2 gap-px overflow-hidden rounded-lg border bg-(--ui-border) [&>div]:px-4 [&>div]:py-3 max-sm:[&>div:last-child:nth-child(odd)]:col-span-2"
    :class="tiles"
  >
    <div v-if="times">
      <dt class="text-muted text-xs">{{ t('visit.facts.time') }}</dt>
      <dd class="text-highlighted font-semibold tabular-nums">
        <TimeOfDay :at="startedAt" />
        <template v-if="endedAt"> → <TimeOfDay :at="endedAt" /></template>
      </dd>
    </div>
    <div>
      <dt class="text-muted text-xs">{{ t('visit.facts.duration') }}</dt>
      <dd class="text-highlighted font-semibold tabular-nums">
        {{ duration ?? lowercase(t('visits.inProgress')) }}
      </dd>
    </div>
    <div v-if="weather">
      <dt class="text-muted text-xs">{{ t('visit.facts.weather') }}</dt>
      <dd class="text-highlighted flex items-center gap-1.5 font-semibold tabular-nums">
        <UIcon v-if="sky" :name="sky.icon" class="size-4 shrink-0" />
        <template v-if="weather.temperature !== null">{{ formatTemperature(weather.temperature) }}</template>
        <template v-else-if="sky">{{ t(`weather.sky.${sky.kind}`) }}</template>
      </dd>
      <dd class="text-muted text-xs">
        <template v-if="sky && weather.temperature !== null">{{ t(`weather.sky.${sky.kind}`) }}</template>
        <template v-if="(weather.windSpeed ?? 0) >= 30">
          · {{ t('visit.wind', { speed: formatWind(weather.windSpeed!) }) }}
        </template>
        <template v-if="weather.humidity !== null">
          · {{ t('visit.humidity', { value: formatPercent(weather.humidity / 100) }) }}
        </template>
        <UTooltip v-if="stationSource" :text="stationSource.detail">
          <span class="text-dimmed"> · {{ t('weather.via', { source: stationSource.label }) }}</span>
        </UTooltip>
      </dd>
    </div>
    <div v-if="sun">
      <dt class="text-muted text-xs">{{ t('visit.facts.sun') }}</dt>
      <dd class="text-highlighted flex items-start gap-1.5 text-sm font-medium">
        <UIcon :name="sun.event === 'sunset' ? 'i-lucide-sunset' : 'i-lucide-sunrise'" class="mt-0.5 size-4 shrink-0" />
        {{ sunMomentLabel(sun) }}
      </dd>
    </div>
  </dl>
</template>

<script setup lang="ts">
// When a visit happened, at a glance: time, duration, weather and the sun, in tiles.
const props = defineProps<{
  startedAt: string;
  endedAt: string | null;
  /** Already formatted; empty while the visit is in progress. */
  duration: string | null;
  weather: Weather | null;
  sun: SunMoment | null;
  /** Arrival and departure times; a shared link may hide them. */
  times?: boolean;
}>();

const t = useTranslate();
const { formatList, formatPercent, formatTemperature, formatWind, lowercase, sunMomentLabel } = useFormat();

const sky = computed(() => skyOf(props.weather?.weatherCode ?? null));

// The site's station replaced some of Open-Meteo's values: a discreet mention, the fields in the tooltip.
const stationSource = computed(() => {
  const sources = Object.entries(props.weather?.sources ?? {});
  if (!sources.length) return null;
  const label = weatherSourceLabel(sources[0]![1]);
  const fields = formatList(sources.map(([field]) => t(`weather.fields.${field}`)));
  return { label, detail: t('weather.sourceDetail', { fields, source: label }) };
});

// Two columns on a phone, one row of up to four tiles beyond.
const tiles = computed(() => {
  const count = [props.times, true, !!props.weather, !!props.sun].filter(Boolean).length;
  return { 1: 'sm:grid-cols-1', 2: 'sm:grid-cols-2', 3: 'sm:grid-cols-3', 4: 'sm:grid-cols-4' }[count];
});
</script>
