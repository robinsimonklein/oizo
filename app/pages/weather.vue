<template>
  <UDashboardPanel id="weather">
    <template #header>
      <AppNavbar :title="t('weather.title')" back="/" back-until="always" />
    </template>

    <template #body>
      <!-- The day, its hours and the sun follow the browser's clock and time zone. -->
      <div class="mx-auto w-full max-w-3xl space-y-6">
        <UEmpty v-if="sitesLoaded && !placed" icon="i-ph-map-pin" :description="t('weather.unplaced')" />

        <template v-if="placed">
          <section class="space-y-4">
            <p v-if="sites.length > 1" class="text-muted text-center text-sm">{{ placed.name }}</p>
            <SunArc
              v-if="sun"
              :sunrise="sun.sunrise"
              :sunset="sun.sunset"
              :at="now"
              :altitude="sunAltitude(now, placed.latitude, placed.longitude)"
              tall
              class="mx-auto max-w-md"
            >
              <template #middle>
                <div v-if="weather" class="flex items-center gap-1.5">
                  <UIcon v-if="sky" :name="skyDrawing(sky.kind, isNight(now))" class="size-10 shrink-0" />
                  <span v-if="weather.temperature !== null" class="text-highlighted text-2xl font-semibold">
                    {{ formatTemperature(weather.temperature) }}
                  </span>
                  <span v-if="sky" class="text-sm">{{ t(`weather.sky.${sky.kind}`) }}</span>
                </div>
              </template>
              {{ moment }}
            </SunArc>
            <!-- Neither sunrise nor sunset near the poles: the weather alone. -->
            <p
              v-else-if="weather && weather.temperature !== null"
              class="text-highlighted text-center text-2xl font-semibold"
            >
              {{ formatTemperature(weather.temperature) }}
            </p>

            <div v-if="seasonal || stationSource" class="flex flex-wrap items-center justify-center gap-x-2 text-sm">
              <UTooltip v-if="seasonal" :text="seasonal.detail">
                <span>{{ seasonal.label }}</span>
              </UTooltip>
              <UTooltip v-if="stationSource" :text="stationSource.detail">
                <span class="text-muted">{{ t('weather.via', { source: stationSource.label }) }}</span>
              </UTooltip>
            </div>
          </section>

          <template v-if="weather">
            <dl class="border-default grid grid-cols-3 gap-3 border-y py-3.5">
              <div v-for="fact in facts" :key="fact.label" class="flex flex-col">
                <UIcon :name="fact.icon" class="text-toned size-5" />
                <dt class="text-muted order-last text-[0.8125rem]">{{ fact.label }}</dt>
                <dd class="text-highlighted mt-0.5 text-[1.0625rem] font-semibold tabular-nums">{{ fact.value }}</dd>
              </div>
            </dl>

            <section v-if="curve.length > 2" class="space-y-1.5">
              <h2 class="text-highlighted text-[1.0625rem] font-semibold">{{ t('weather.curve') }}</h2>
              <DayCurve :hours="curve" :visits="visits" :now="now" />
            </section>

            <section v-if="next.length" class="space-y-2.5">
              <h2 class="text-highlighted text-[1.0625rem] font-semibold">{{ t('weather.nextHours') }}</h2>
              <ol class="grid grid-cols-5 sm:grid-cols-8">
                <li
                  v-for="(hour, index) in next"
                  :key="hour.time"
                  class="flex flex-col items-center"
                  :class="{ 'max-sm:hidden': index >= 5 }"
                >
                  <span class="text-muted text-[0.8125rem]">{{ formatHour(hour.at.getHours()) }}</span>
                  <UIcon v-if="hour.sky" :name="hour.sky.icon" class="size-9.5" />
                  <span v-if="hour.sky" class="sr-only">{{ hour.sky.label }}</span>
                  <span class="text-highlighted font-semibold tabular-nums">
                    {{ hour.temperature === null ? '–' : formatDegrees(hour.temperature) }}
                  </span>
                </li>
              </ol>
            </section>
          </template>
          <UEmpty v-else-if="loaded" icon="i-ph-cloud-slash" :description="t('weather.none')" />
        </template>
      </div>
    </template>
  </UDashboardPanel>
</template>

<script setup lang="ts">
const t = useTranslate();
useHead({ title: () => t('weather.title') });
const {
  formatDegrees,
  formatHour,
  formatList,
  formatPercent,
  formatRainfall,
  formatTemperature,
  formatWind,
  sunMomentLabel,
} = useFormat();

const now = ref(new Date());
useRefresh(() => (now.value = new Date()), 30_000);

const { data: sites, status: sitesStatus } = useSites();
const sitesLoaded = useLoaded(sitesStatus);
const { placed, weather, loaded } = useSiteWeather();

const today = computed(() => shownDay(now.value).from);
const tomorrow = computed(() => daysBefore(today.value, -1));

// The hours of the day, then those to come: in the evening, they are tomorrow's.
const hourly = useAsyncData(
  'weather-hours',
  async () => {
    if (!placed.value) return [];
    const to = daysBefore(today.value, -2);
    return await $fetch<Weather[]>(`/api/sites/${placed.value.id}/weather/hours`, {
      query: { from: today.value.toISOString(), to: to.toISOString() },
    });
  },
  { server: false, default: () => [], watch: [() => placed.value?.id, () => today.value.getTime()] },
);
const hours = computed(() => hourly.data.value.map(hour => ({ ...hour, at: new Date(hour.time) })));

// Today on the site against its seasonal normal.
const { data: normal, refresh: refreshNormal } = useAsyncData(
  'weather-normal',
  async () =>
    placed.value
      ? await $fetch<DayNormal | null>(`/api/sites/${placed.value.id}/normal`, {
          query: {
            from: today.value.toISOString(),
            to: tomorrow.value.toISOString(),
            day: calendarDay(today.value),
          },
        })
      : null,
  { server: false, watch: [() => placed.value?.id, () => today.value.getTime()] },
);
useRefresh(() => Promise.all([hourly.refresh(), refreshNormal()]), 15 * 60_000);

// The birds of the site whose weather it is.
const { data: visits, refresh: refreshVisits } = useAsyncData(
  'weather-visits',
  async () =>
    placed.value
      ? await $fetch<Visit[]>('/api/visits', { query: { since: today.value.toISOString(), site: placed.value.id } })
      : [],
  { server: false, default: () => [], watch: [() => placed.value?.id, () => today.value.getTime()] },
);
useVisitEvents(() => {
  now.value = new Date();
  refreshVisits();
});

const sunOf = (at: Date) => placed.value && sunDay(at, placed.value.latitude, placed.value.longitude);
const isNight = (at: Date) => {
  const day = sunOf(at);
  return !!day && (at < day.sunrise || at >= day.sunset);
};
const sun = computed(() => sunOf(now.value));
const moment = computed(() => {
  const found = placed.value && sunMoment(now.value, placed.value.latitude, placed.value.longitude);
  return found ? sunMomentLabel({ ...found, minutes: Math.max(1, found.minutes) }) : '';
});
const sky = computed(() => skyOf(weather.value?.weatherCode ?? null));

// Rain since midnight. The hour in progress holds its forecast too: only its share that is over counts.
const rainfall = computed(() => {
  const past = hours.value.filter(({ at }) => at <= now.value);
  return past.length
    ? past.reduce(
        (sum, hour) => sum + (hour.precipitation ?? 0) * Math.min(1, (now.value.getTime() - hour.at.getTime()) / HOUR),
        0,
      )
    : null;
});
const facts = computed(() => {
  const { windSpeed, humidity } = weather.value ?? {};
  return [
    { icon: 'i-ph-wind', label: t('today.conditions.wind'), value: windSpeed == null ? '–' : formatWind(windSpeed) },
    {
      icon: 'i-ph-drop-half-bottom',
      label: t('today.conditions.humidity'),
      value: humidity == null ? '–' : formatPercent(humidity / 100),
    },
    {
      icon: 'i-ph-cloud-rain',
      label: t('today.conditions.rain'),
      value: rainfall.value === null ? '–' : formatRainfall(rainfall.value),
    },
  ];
});

// The day's mean (Open-Meteo, the forecast included) and that of the date.
const seasonal = computed(() => {
  if (!normal.value) return null;
  const { temperature, normal: usual } = normal.value;
  const gap = temperature - usual;
  return {
    label: t(`weather.normal.${anomalyKind(gap)}`, { gap: formatTemperature(Math.abs(gap)) }),
    detail: t('weather.normal.detail', {
      mean: formatTemperature(temperature),
      normal: formatTemperature(usual),
      from: NORMAL_PERIOD.from,
      to: NORMAL_PERIOD.to,
    }),
  };
});

// The site's station replaced some of Open-Meteo's values: a discreet mention, the fields in the tooltip.
const stationSource = computed(() => {
  const sources = Object.entries(weather.value?.sources ?? {});
  if (!sources.length) return null;
  const label = weatherSourceLabel(sources[0]![1]);
  const fields = formatList(sources.map(([field]) => t(`weather.fields.${field}`)));
  return { label, detail: t('weather.sourceDetail', { fields, source: label }) };
});

// The curve covers the light of the day, from the hour of dawn to the one after dusk, and any visit out of it.
const curve = computed(() => {
  const starts = visits.value.map(({ startedAt }) => Date.parse(startedAt));
  const from = Math.min(sun.value?.dawn.getTime() ?? today.value.getTime(), ...starts);
  const to = Math.max(sun.value?.dusk.getTime() ?? tomorrow.value.getTime(), ...starts);
  return hours.value.flatMap(({ at, temperature }) =>
    temperature !== null && at.getTime() > from - HOUR && at.getTime() < to + HOUR && at < tomorrow.value
      ? [{ at, temperature }]
      : [],
  );
});

const next = computed(() =>
  hours.value
    .filter(({ at }) => at > now.value)
    .slice(0, 8)
    .map(hour => {
      const kind = skyOf(hour.weatherCode)?.kind;
      return {
        ...hour,
        sky: kind ? { icon: skyDrawing(kind, isNight(hour.at)), label: t(`weather.sky.${kind}`) } : null,
      };
    }),
);
</script>
