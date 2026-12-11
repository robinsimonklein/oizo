<template>
  <UDashboardPanel id="stats">
    <template #header>
      <AppNavbar :title="t('nav.stats')" site />
    </template>

    <template #body>
      <UTabs v-model="period" :items="periods" :content="false" size="sm" class="shrink-0 sm:w-80" />
      <SitePositionBanner />
      <UAlert v-if="error" color="error" variant="subtle" :title="t('stats.loadFailed')" />
      <UEmpty
        v-else-if="data && !data.visits.length"
        variant="naked"
        icon="i-lucide-chart-column"
        :description="t('stats.empty')"
        class="flex-1"
      />

      <template v-else-if="data">
        <StatTiles :tiles="tiles" />

        <div class="detail:grid-cols-2 grid items-start gap-6">
          <section class="space-y-2">
            <h2 class="text-highlighted text-sm font-medium">{{ t('stats.visitsPerDay') }}</h2>
            <SpeciesLegend :items="legend" />
            <UChart
              type="bar"
              :data="days"
              index="label"
              :categories="stackCategories"
              stacked
              :legend="false"
              :format="integer"
              :height="180"
              :aria-label="t('stats.visitsPerDayAria')"
            />
          </section>

          <section class="space-y-2">
            <h2 class="text-highlighted text-sm font-medium">{{ t('stats.speciesPerDay') }}</h2>
            <UChart
              type="bar"
              :data="speciesDays"
              index="label"
              :categories="[{ key: 'value', label: t('nav.species') }]"
              :format="integer"
              :height="180"
              :aria-label="t('stats.speciesPerDayAria')"
            />
          </section>

          <section class="space-y-2">
            <h2 class="text-highlighted text-sm font-medium">{{ t('stats.arrivalHours') }}</h2>
            <p v-if="sunSummary" class="text-muted flex items-start gap-1.5 text-sm">
              <UIcon name="i-lucide-sunrise" class="mt-0.5 size-4 shrink-0" />
              <span>
                <i18n-t v-if="sunSummary.sun" keypath="stats.sunToday" scope="global" tag="span">
                  <template #sunrise><TimeOfDay :at="sunSummary.sun.sunrise" /></template>
                  <template #sunset><TimeOfDay :at="sunSummary.sun.sunset" /></template>
                </i18n-t>
                {{ sunSummary.firstBird }}
              </span>
            </p>
            <SpeciesLegend :items="legend" />
            <UChart
              type="bar"
              :data="hours"
              index="label"
              :categories="stackCategories"
              stacked
              :legend="false"
              :format="integer"
              :height="180"
              :aria-label="t('stats.arrivalHoursAria')"
            />
          </section>

          <section v-if="affluence" class="detail:col-span-2 space-y-2">
            <h2 class="text-highlighted text-sm font-medium">{{ t('stats.byWeather') }}</h2>
            <p class="text-muted text-sm">{{ t('stats.byWeatherHint') }}</p>
            <div class="grid gap-4 sm:grid-cols-2">
              <UChart
                v-for="chart in affluence"
                :key="chart.title"
                type="bar"
                :data="chart.data"
                index="label"
                :categories="[{ key: 'perHour', label: t('stats.visitsPerHour') }]"
                :format="oneDecimal"
                :height="160"
                :aria-label="chart.title"
              />
            </div>
          </section>

          <section v-if="speciesHours.length" class="space-y-2">
            <h2 class="text-highlighted text-sm font-medium">{{ t('stats.speciesHours') }}</h2>
            <HourGrid :rows="speciesHours" :caption="t('stats.speciesHoursCaption')" label-width="7.5rem" />
          </section>

          <section v-if="firsts.length" class="detail:col-span-2 space-y-2">
            <h2 class="text-highlighted text-sm font-medium">{{ t('stats.firsts') }}</h2>
            <ul class="divide-default border-default divide-y rounded-lg border">
              <li v-for="item in firsts" :key="item.id">
                <ULink
                  :to="`/species/${item.id}`"
                  class="hover:bg-muted flex items-center gap-3 rounded-none px-3 py-2 text-sm -outline-offset-3"
                >
                  <VisitThumbnail :detection-id="coverOf(item.id)" class="size-10!" />
                  <span class="text-highlighted grow truncate">{{ item.name }}</span>
                  <UBadge v-if="item.new" :label="t('stats.new')" color="success" variant="subtle" size="sm" />
                  <span class="text-muted shrink-0 tabular-nums">
                    <ShortDay :at="item.at" />, <TimeOfDay :at="item.at" />
                  </span>
                </ULink>
              </li>
            </ul>
          </section>

          <section v-if="ranking.length" class="detail:col-span-2 space-y-2">
            <h2 class="text-highlighted text-sm font-medium">{{ t('stats.topSpecies') }}</h2>
            <ol class="space-y-3">
              <li v-for="item in ranking" :key="item.id">
                <ULink :to="`/species/${item.id}`" class="flex items-center gap-3">
                  <VisitThumbnail :detection-id="coverOf(item.id)" class="size-12!" />
                  <div class="min-w-0 grow space-y-1">
                    <p class="flex items-baseline justify-between gap-3 text-sm">
                      <span class="text-highlighted truncate">{{ item.name }}</span>
                      <span class="text-muted shrink-0 tabular-nums">
                        {{ t('summary.visits', { count: item.visits }) }} · {{ formatPresence(item.presence)
                        }}<template v-if="item.birds > 1"> · {{ t('stats.upTo', { count: item.birds }) }}</template>
                      </span>
                    </p>
                    <div
                      class="h-1.5 rounded-r-sm"
                      :style="{
                        width: `${(item.visits / ranking[0]!.visits) * 100}%`,
                        background: colors.get(item.id) ?? OTHER_COLOR,
                      }"
                    />
                  </div>
                </ULink>
              </li>
            </ol>
          </section>
        </div>
      </template>
    </template>
  </UDashboardPanel>
</template>

<script setup lang="ts">
const t = useTranslate();
const { formatHour, formatNumber, formatPresence, formatShortDay, lowercase, sunriseGapLabel, temperatureBandLabel } =
  useFormat();
useHead({ title: () => `${t('nav.stats')} · Oizo` });

const period = ref<Period>('week');
const periods = computed(() => [
  { label: t('stats.periods.week'), value: 'week' },
  { label: t('stats.periods.month'), value: 'month' },
  { label: t('stats.periods.season'), value: 'season' },
]);

// Computed in the browser: the period starts at midnight where they are.
const since = computed(() => periodStart(period.value).toISOString());
const { data, error, refresh } = useFetch<StatsData>('/api/stats', {
  query: { since, site: useSiteQuery() },
  server: false,
});
useRefresh(refresh, 60_000);

const ranking = computed(() => (data.value ? topSpecies(data.value) : []));

const oneDecimal = (value: number) => formatNumber(value, 1);

// The day's sun at the first placed site (or the selected site), and the usual time of the first bird.
const sunSummary = computed(() => {
  const site = data.value?.sites[0];
  if (!site) return null;
  const day = sunDay(new Date(), site.latitude, site.longitude);
  const first = firstBirdAfterSunrise(data.value!);
  const firstBird = first === null ? null : t('stats.firstBird', { when: lowercase(sunriseGapLabel(first)) });
  return day || firstBird ? { sun: day, firstBird } : null;
});

const affluence = computed(() => {
  if (!data.value?.weather.length) return null;
  const { precipitation, temperature } = weatherAffluence(data.value);
  if (!precipitation.length) return null;
  function rows<Key>(items: Affluence<Key>[], label: (_key: Key) => string) {
    return items.map(({ key, perHour, hours }) => ({
      label: t('stats.affluenceLabel', { label: label(key), hours: formatNumber(hours) }),
      perHour,
    }));
  }
  return [
    {
      title: t('stats.visitsPerHourByRain'),
      data: rows(precipitation, kind => t(`weather.precipitation.${kind}`)),
    },
    {
      title: t('stats.visitsPerHourByTemperature'),
      data: rows(temperature, band => temperatureBandLabel(band)),
    },
  ];
});

const tiles = computed(() => [
  { label: t('nav.visits'), value: data.value?.visits.length },
  { label: t('nav.species'), value: ranking.value.length },
  { label: t('stats.presence'), value: formatPresence(presence(data.value?.visits ?? [])) },
  { label: t('stats.maxCount'), value: data.value && maxBirds(data.value.visits).overall },
]);

// The top 6 species of the ranking get their color, the others (and the unknown ones) are gray.
const colors = computed(() => speciesColors(ranking.value.map(item => item.id)));
const coverOf = (id: number) => data.value?.species.find(item => item.id === id)?.coverId ?? null;

const stackCategories = computed(() => [
  ...ranking.value
    .filter(item => colors.value.has(item.id))
    .map(item => ({ key: `s${item.id}`, label: item.name, color: colors.value.get(item.id)! })),
  { key: 'other', label: t('stats.others'), color: OTHER_COLOR },
]);
const legend = computed(() => stackCategories.value.map(({ label, color }) => ({ label, color })));
// Each row has all the series, at zero when the species did not come.
const withZeros = (row: Record<string, number | string>) => ({
  ...Object.fromEntries(stackCategories.value.map(({ key }) => [key, 0])),
  ...row,
});

// Counts: no decimals on the axis.
const integer = (value: number) => (Number.isInteger(value) ? String(value) : '');

type ChartRow = Record<string, number | string>;

const days = computed((): ChartRow[] =>
  stackedPerDay(data.value?.visits ?? [], periodStart(period.value), colors.value).map(({ date, row }) => ({
    ...withZeros(row),
    label: formatShortDay(date),
  })),
);
const speciesDays = computed(() =>
  speciesPerDay(data.value?.visits ?? [], periodStart(period.value)).map(({ date, value }) => ({
    label: formatShortDay(date),
    value,
  })),
);

// The 8 most present species, hour by hour.
const speciesHours = computed(() => {
  const top = ranking.value.slice(0, 8);
  return speciesPerHour(
    data.value?.visits ?? [],
    top.map(item => item.id),
  ).map((values, index) => ({ label: top[index]!.name, values }));
});

// Arrivals of the period; "New" for a species never seen before.
const firsts = computed(() => (data.value ? arrivals(data.value).slice(0, 10) : []));

const hours = computed((): ChartRow[] =>
  stackedPerHour(data.value?.visits ?? [], colors.value).map(row => ({
    ...withZeros(row),
    label: formatHour(Number(row.hour)),
  })),
);
</script>
