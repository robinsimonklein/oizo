<template>
  <UDashboardPanel id="stats">
    <template #header>
      <AppNavbar :title="t('nav.stats')" site />
    </template>

    <template #body>
      <div>
        <SitePositionBanner class="mb-4" />

        <div class="flex flex-col gap-8 sm:gap-10">
          <!-- The period: what stands out, and its figures. -->
          <section class="space-y-4">
            <header class="flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
              <div class="min-w-0">
                <p class="text-muted text-sm">
                  {{ formatDayRange(from, now) }}<template v-if="selected"> · {{ selected.name }}</template>
                </p>
                <h2 class="text-highlighted mt-1 text-2xl font-semibold tracking-tight text-balance sm:text-3xl">
                  <template v-if="headline">{{ headline }}</template>
                  <USkeleton v-else class="h-8 w-64" />
                </h2>
              </div>
              <UTabs v-model="period" :items="periods" :content="false" size="sm" />
            </header>
            <KeyFigures v-if="visits.length" :figures="figures" />
            <LoadingSkeleton v-else-if="!data && !error" kind="figures" :count="3" />
            <!-- What the period is compared with: the one before it, or the same a year earlier. -->
            <div v-if="data" class="flex flex-wrap items-center gap-x-3 gap-y-2">
              <UTabs
                v-if="period !== 'year'"
                v-model="basis"
                :items="bases"
                :content="false"
                size="xs"
                variant="link"
                :aria-label="t('stats.compareWith')"
              />
              <p class="text-muted text-sm" data-comparison>
                {{
                  t(compared && !compared.visits.length ? 'stats.nothingToCompare' : 'stats.comparedWith', {
                    range: formatDayRange(comparison.from, comparison.to),
                  })
                }}
              </p>
            </div>
          </section>

          <UAlert v-if="error" color="error" variant="subtle" :title="t('stats.loadFailed')" />

          <LoadingSkeleton v-else-if="!data" kind="charts" :count="2" />

          <template v-else-if="visits.length">
            <div class="detail:grid-cols-2 grid items-start gap-x-10 gap-y-8 sm:gap-y-10">
              <section class="space-y-3" :class="{ 'detail:col-span-2': !weather }">
                <h3 class="text-highlighted text-sm font-medium">{{ t('stats.visitsPerDay') }}</h3>
                <StackedBars :bars="dayBars" :caption="t('stats.visitsPerDayAria')" centered />
                <ChartLegend :species="ranking" :colors="colors" />
                <p v-if="daysSummary" class="text-muted text-sm">{{ daysSummary }}</p>
              </section>

              <section v-if="weather" class="space-y-3">
                <h3 class="text-highlighted text-sm font-medium">{{ t('stats.byWeather') }}</h3>
                <p class="text-muted text-sm">{{ t('stats.byWeatherHint', { hours: FEW_HOURS }) }}</p>
                <div class="grid gap-6 sm:grid-cols-[2fr_3fr]">
                  <div
                    v-for="chart in weather"
                    :key="chart.title"
                    class="space-y-2"
                    :class="{ 'sm:col-span-2': chart.wide }"
                  >
                    <h4 class="text-muted text-xs">{{ chart.title }}</h4>
                    <StackedBars :bars="chart.bars" :caption="chart.caption" centered height="h-20" />
                    <p v-if="chart.note" class="text-muted text-sm">{{ chart.note }}</p>
                  </div>
                </div>
              </section>
            </div>

            <!-- The species of the period, the most present first: their dot is their color in the charts. -->
            <section class="space-y-3">
              <h3 class="text-highlighted text-sm font-medium">{{ t('nav.species') }}</h3>
              <ul class="grid grid-cols-3 gap-x-3 gap-y-4 sm:grid-cols-5 lg:grid-cols-8">
                <li v-for="item in species" :key="item.id">
                  <SpeciesPortrait
                    :id="item.id"
                    :name="item.name"
                    :cover-id="item.coverId"
                    :color="colors.get(item.id) ?? OTHER_COLOR"
                    :is-new="item.isNew"
                    :rarity="item.rarity"
                  >
                    {{ t('summary.visits', { count: item.visits }) }}<br />
                    {{ formatPresence(item.presence)
                    }}<template v-if="item.birds > 1"> · {{ t('stats.upTo', { count: item.birds }) }}</template>
                  </SpeciesPortrait>
                </li>
              </ul>
            </section>

            <!-- From one period to the other: which species came, which did not come back, which changed. -->
            <section v-if="changes.length" class="space-y-3" data-species-changes>
              <h3 class="text-highlighted text-sm font-medium">{{ t('stats.changes.title') }}</h3>
              <dl class="grid gap-x-10 gap-y-4 sm:grid-cols-2">
                <div v-for="group in changes" :key="group.key" class="space-y-1.5">
                  <dt class="text-muted text-xs">{{ group.label }}</dt>
                  <dd class="flex flex-wrap gap-1.5">
                    <UButton
                      v-for="item in group.items"
                      :key="item.id"
                      :to="`/species/${item.id}`"
                      color="neutral"
                      variant="outline"
                      size="xs"
                    >
                      {{ item.name }}<span v-if="item.note" class="text-muted">{{ item.note }}</span>
                    </UButton>
                  </dd>
                </div>
              </dl>
            </section>

            <div class="detail:grid-cols-2 grid items-start gap-x-10 gap-y-8 sm:gap-y-10">
              <section class="space-y-3">
                <h3 class="text-highlighted text-sm font-medium">{{ t('stats.arrivalHours') }}</h3>
                <StackedBars :bars="hourBars" :caption="t('stats.arrivalHoursAria')" :bands="night" />
                <ChartLegend :species="ranking" :colors="colors" />
                <div class="text-muted space-y-0.5 text-sm">
                  <p v-if="peak">{{ peak }}</p>
                  <p v-if="firstBird">{{ firstBird }}</p>
                </div>
              </section>

              <section v-if="speciesHours.length" class="space-y-3">
                <h3 class="text-highlighted text-sm font-medium">{{ t('stats.speciesHours') }}</h3>
                <HourGrid
                  :rows="speciesHours"
                  :caption="t('stats.speciesHoursCaption')"
                  :from="range.from"
                  :to="range.to"
                  label-width="7.5rem"
                />
              </section>
            </div>
          </template>
        </div>
      </div>
    </template>
  </UDashboardPanel>
</template>

<script setup lang="ts">
import type { StackedBar } from '~/components/StackedBars.vue';

// A main tab: kept aside when another is shown, and found again as it was left (see `useRefresh`).
definePageMeta({ keepalive: true });

const t = useTranslate();
const {
  dayHeadline,
  formatChange,
  formatDayRange,
  formatDifference,
  formatHour,
  formatNumber,
  formatPresence,
  formatShortDay,
  lowercase,
  sunriseGapLabel,
  formatTemperature,
  temperatureBandLabel,
} = useFormat();
useHead({ title: () => `${t('nav.stats')} · Oizo` });

const period = ref<Period>('week');
const periods = computed(() => [
  { label: t('stats.periods.week'), value: 'week' },
  { label: t('stats.periods.month'), value: 'month' },
  { label: t('stats.periods.season'), value: 'season' },
  { label: t('stats.periods.year'), value: 'year' },
]);

// Computed in the browser: the period starts at midnight where they are.
const now = ref(new Date());
const from = computed(() => periodStart(period.value, now.value));
const since = computed(() => from.value.toISOString());
const site = useSiteQuery();
const { data: sites } = useSites();
const selected = computed(() => sites.value.find(item => item.id === site.value));
const { data, error, refresh } = useFetch<StatsData>('/api/stats', { query: { since, site }, server: false });

// The window compared with, as long as the period so far; moved on the hour only, not to fetch it again every minute.
const basis = ref<ComparisonBasis>('previous');
const bases = computed(() => [
  { label: t('stats.bases.previous'), value: 'previous' },
  { label: t('stats.bases.lastYear'), value: 'lastYear' },
]);
const hour = computed(() => new Date(now.value).setMinutes(0, 0, 0));
const comparison = computed(() => comparisonWindow(period.value, basis.value, new Date(hour.value)));
const { data: compared } = useFetch<StatsData>('/api/stats', {
  query: {
    since: computed(() => comparison.value.from.toISOString()),
    until: computed(() => comparison.value.to.toISOString()),
    site,
  },
  server: false,
});

useRefresh(() => (now.value = new Date()), 60_000);
useVisitEvents(() => {
  now.value = new Date();
  refresh();
});

const visits = computed(() => data.value?.visits ?? []);
const ranking = computed(() => (data.value ? topSpecies(data.value) : []));
// Six species get a color, in the charts as on the portraits: the usual ones their own, then the most present; the
// others are gray.
const colors = computed(() =>
  speciesColors(
    ranking.value.map(item => item.id),
    colorSlots(data.value?.species ?? []),
  ),
);
const partsOf = ({ parts }: StackedVisits) =>
  parts.map(part => ({
    key: part.id ?? 'other',
    value: part.visits,
    color: (part.id !== null && colors.value.get(part.id)) || OTHER_COLOR,
  }));

// What stands out, as on the today page: a new species, otherwise the largest group, otherwise the most seen.
const headline = computed(() => {
  if (!data.value) return null;
  if (!visits.value.length) return t('stats.empty');
  return dayHeadline({
    visits: visits.value.length,
    highlight: highlightOf(data.value.species, visits.value, from.value),
  });
});

// The figures, each with its change from the window compared with, when it had visits.
const before = computed(() => (compared.value?.visits.length ? compared.value : null));
const previousRanking = computed(() => (before.value ? topSpecies(before.value) : []));
const changeNote = (after: number, earlier: number) => {
  const change = relativeChange(after, earlier);
  return change === null ? undefined : formatChange(change);
};
const figures = computed(() => [
  {
    label: t('nav.visits'),
    value: visits.value.length,
    note: before.value ? changeNote(visits.value.length, before.value.visits.length) : undefined,
  },
  {
    label: t('nav.species'),
    value: ranking.value.length,
    note: before.value ? formatDifference(ranking.value.length - previousRanking.value.length) : undefined,
  },
  {
    label: t('stats.presence'),
    value: formatPresence(presence(visits.value)),
    note: before.value ? changeNote(presence(visits.value), presence(before.value.visits)) : undefined,
  },
  { label: t('stats.maxCount'), value: maxBirds(visits.value).overall },
]);

const MOST_CHANGES = 6;
const changes = computed(() => {
  if (!before.value) return [];
  const { arrived, gone, more, fewer } = compareSpecies(ranking.value, previousRanking.value);
  // The largest changes only.
  const withChange = (items: typeof more) =>
    items.slice(0, MOST_CHANGES).map(item => ({ ...item, note: ` ${formatChange(item.change)}` }));
  return [
    { key: 'arrived', label: t('stats.changes.arrived'), items: arrived.map(item => ({ ...item, note: '' })) },
    { key: 'gone', label: t('stats.changes.gone'), items: gone.map(item => ({ ...item, note: '' })) },
    { key: 'more', label: t('stats.changes.more'), items: withChange(more) },
    { key: 'fewer', label: t('stats.changes.fewer'), items: withChange(fewer) },
  ].filter(group => group.items.length);
});

// Day by day: a label every few days, today's always; its count above each bar while there are few.
const days = computed(() => periodDays(visits.value, from.value, colors.value, now.value));
const dayBars = computed((): StackedBar[] => {
  const count = days.value.length;
  const step = count <= 10 ? 1 : count <= 21 ? 3 : count <= 45 ? 7 : 14;
  return days.value.map((day, index) => ({
    key: day.date.getTime(),
    label: (count - 1 - index) % step === 0 ? formatShortDay(day.date) : '',
    title: [
      formatShortDay(day.date),
      t('summary.visits', { count: day.visits }),
      t('summary.species', { count: day.species }),
    ].join(' · '),
    parts: partsOf(day),
    note: count <= 14 && day.visits ? formatNumber(day.visits) : undefined,
    // To the visits list, at that day.
    to: day.visits ? { path: '/visits', query: { day: dayKey(day.date) } } : undefined,
  }));
});
// The busiest day, and how many species a day (the days with visits only: without any, the camera may have been off).
const daysSummary = computed(() => {
  const active = days.value.filter(day => day.visits);
  if (active.length < 2) return null;
  const busiest = active.reduce((best, day) => (day.visits > best.visits ? day : best));
  const average = Math.round(active.reduce((sum, day) => sum + day.species, 0) / active.length);
  const most = Math.max(...active.map(day => day.species));
  return [
    t('stats.busiestDay', {
      day: formatShortDay(busiest.date),
      visits: t('summary.visits', { count: busiest.visits }),
    }),
    t('stats.speciesADay', { count: average }) + (most > average ? `, ${t('stats.upTo', { count: most })}` : ''),
  ].join(' · ');
});

// Hour by hour, around the hours with birds, with the night tinted after the period's mean sunrise and sunset at the
// first placed site (the selected one, when there is one).
const sun = computed(() => {
  const place = data.value?.sites[0];
  return place ? periodSun(from.value, now.value, place.latitude, place.longitude) : null;
});
const hours = computed(() => periodHours(visits.value, colors.value));
const range = computed(() =>
  hourRange(
    hours.value.map(hour => hour.visits),
    sun.value,
  ),
);
const hourBars = computed((): StackedBar[] => {
  const { from: first, to } = range.value;
  const step = to - first > 12 ? 3 : 2;
  return hours.value.slice(first, to).map((hour, index) => ({
    key: first + index,
    label: (first + index) % step === 0 ? formatHour(first + index) : '',
    title: `${formatHour(first + index)} · ${t('summary.visits', { count: hour.visits })}`,
    parts: partsOf(hour),
  }));
});
const night = computed(() => {
  if (!sun.value) return [];
  const { from: first, to } = range.value;
  const at = (hour: number) => Math.min(100, Math.max(0, (100 * (hour - first)) / (to - first)));
  const sunrise = at(sun.value.sunrise);
  const sunset = at(sun.value.sunset);
  return [
    ...(sunrise > 0 ? [{ left: 0, width: sunrise }] : []),
    ...(sunset < 100 ? [{ left: sunset, width: 100 - sunset }] : []),
  ];
});
// The busiest hour (the earliest in case of a tie), once there are a few visits.
const peak = computed(() => {
  if (visits.value.length < 3) return null;
  const hour = hours.value.reduce((best, item, index) => (item.visits > hours.value[best]!.visits ? index : best), 0);
  return t('today.peak', {
    from: formatHour(hour),
    to: formatHour(hour + 1),
    visits: t('summary.visits', { count: hours.value[hour]!.visits }),
  });
});
const firstBird = computed(() => {
  const gap = data.value ? firstBirdAfterSunrise(data.value) : null;
  return gap === null ? null : t('stats.firstBird', { when: lowercase(sunriseGapLabel(gap)) });
});

// The 8 most present species, hour by hour.
const speciesHours = computed(() => {
  const top = ranking.value.slice(0, 8);
  return speciesPerHour(
    visits.value,
    top.map(item => item.id),
  ).map((values, index) => ({ label: top[index]!.name, values }));
});

// The species as portraits, in the order of the ranking: new ones and those rare around the sites are marked.
const species = computed(() => {
  if (!data.value) return [];
  const window = { from: from.value, to: now.value, sun: false };
  const marks = new Map(daySpecies(data.value, window, now.value).map(item => [item.id, item]));
  const covers = new Map(data.value.species.map(item => [item.id, item.coverId]));
  return ranking.value.map(item => ({
    ...item,
    coverId: covers.get(item.id) ?? null,
    isNew: marks.get(item.id)?.isNew ?? false,
    rarity: marks.get(item.id)?.rarity ?? null,
  }));
});

// How far the period's days were from the seasonal normal, on average.
const normalSummary = computed(() => {
  const gap = data.value ? normalGaps(data.value, now.value).mean : null;
  if (gap === null) return undefined;
  return t(`stats.normalGap.${anomalyKind(gap)}`, { gap: formatTemperature(Math.abs(gap)) });
});

// Visits per daylight hour by weather; a kind of weather with too few hours behind it is gray.
const WEATHER_COLOR = 'color-mix(in oklab, var(--ui-primary) 60%, transparent)';
const weather = computed(() => {
  if (!data.value?.weather.length) return null;
  const { precipitation, temperature, anomaly } = weatherAffluence(data.value);
  if (!precipitation.length) return null;
  const bars = <Key,>(items: Affluence<Key>[], label: (_key: Key) => string): StackedBar[] =>
    items.map(({ key, perHour, hours }) => ({
      key: String(key),
      label: label(key),
      sublabel: t('stats.affluenceHours', { hours: formatNumber(hours) }),
      title: t('stats.affluenceTitle', {
        label: label(key),
        perHour: formatNumber(perHour, 1),
        hours: formatNumber(hours),
      }),
      parts: [{ key: 'visits', value: perHour, color: hours < FEW_HOURS ? OTHER_COLOR : WEATHER_COLOR }],
      note: formatNumber(perHour, 1),
    }));
  return [
    {
      title: t('stats.rainOrSnow'),
      caption: t('stats.visitsPerHourByRain'),
      bars: bars(precipitation, kind => t(`weather.precipitation.${kind}`)),
      note: undefined as string | undefined,
      wide: false,
    },
    {
      title: t('stats.temperature'),
      caption: t('stats.visitsPerHourByTemperature'),
      bars: bars(temperature, band => temperatureBandLabel(band)),
      note: undefined,
      wide: false,
    },
    // Days compared with the seasonal normal, once the site's normals are known.
    ...(anomaly.length
      ? [
          {
            title: t('stats.comparedWithNormal'),
            caption: t('stats.visitsPerHourByNormal'),
            bars: bars(anomaly, band => t(`stats.normalBands.${band}`)),
            note: [
              t('stats.normalHint', {
                near: formatTemperature(NEAR_NORMAL),
                far: formatTemperature(FAR_FROM_NORMAL),
                from: NORMAL_PERIOD.from,
                to: NORMAL_PERIOD.to,
              }),
              normalSummary.value,
            ]
              .filter(Boolean)
              .join(' '),
            wide: true,
          },
        ]
      : []),
  ];
});
</script>
