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
                  <template v-if="seasonName">{{ seasonName }} · </template>{{ formatDayRange(from, now)
                  }}<template v-if="selected"> · {{ selected.name }}</template>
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
            <p v-if="before" class="text-muted text-sm" data-comparison>
              {{ t('stats.comparedWith', { range: formatDayRange(before.window.from, before.window.to) }) }}
            </p>
          </section>

          <UAlert v-if="error" color="error" variant="subtle" :title="t('stats.loadFailed')" />

          <LoadingSkeleton v-else-if="!data" kind="charts" :count="2" />

          <template v-else-if="visits.length">
            <!-- On a wide screen, both charts side by side, then the species, their hours and the weather. No legend: the dot of a species below is its
                 color in the charts. -->
            <div class="detail:grid-cols-2 grid items-start gap-x-10 gap-y-8 sm:gap-y-10">
              <section class="space-y-3">
                <h3 class="text-highlighted text-sm font-medium">{{ t(`stats.visitsPer.${timeline.step}`) }}</h3>
                <StackedBars :bars="timelineBars" :caption="t(`stats.visitsPer.${timeline.step}`)" centered />
                <p v-if="busiestDay" class="text-muted text-sm">{{ busiestDay }}</p>
              </section>

              <section class="detail:order-last detail:col-span-2 space-y-3">
                <h3 class="text-highlighted text-sm font-medium">{{ t('nav.species') }}</h3>
                <ul class="grid grid-cols-3 gap-x-3 gap-y-4 sm:grid-cols-5 lg:grid-cols-8">
                  <li v-for="item in species" :key="item.id" :class="{ 'max-sm:hidden': item.extra && !allSpecies }">
                    <SpeciesPortrait
                      :id="item.id"
                      :name="item.name"
                      :cover-id="item.coverId"
                      :color="colors.get(item.id) ?? OTHER_COLOR"
                      :is-new="item.isNew"
                      :rarity="item.rarity"
                    >
                      {{ t('summary.visits', { count: item.visits })
                      }}<template v-if="item.change"><br />{{ item.change }}</template>
                    </SpeciesPortrait>
                  </li>
                </ul>
                <!-- On a phone, the first ones only, until asked. -->
                <UButton
                  v-if="!allSpecies && species.some(item => item.extra)"
                  :label="t('stats.allSpecies', { count: species.length })"
                  trailing-icon="i-ph-caret-down"
                  color="neutral"
                  variant="link"
                  size="sm"
                  class="px-0 sm:hidden"
                  @click="allSpecies = true"
                />
                <p v-if="gone.length" class="text-muted text-sm" data-gone>
                  {{ t('stats.gone', { species: formatList(gone.map(item => item.name)) }) }}
                </p>
              </section>

              <section class="space-y-3">
                <h3 class="text-highlighted text-sm font-medium">{{ t('stats.arrivalHours') }}</h3>
                <StackedBars :bars="hourBars" :caption="t('stats.arrivalHoursAria')" :bands="night" />
                <div class="text-muted space-y-0.5 text-sm">
                  <p v-if="peak">{{ peak }}</p>
                  <p v-if="firstBird">{{ firstBird }}</p>
                </div>
              </section>

              <section v-if="speciesHours.length" class="detail:order-last space-y-3">
                <h3 class="text-highlighted text-sm font-medium">{{ t('stats.speciesHours') }}</h3>
                <HourGrid
                  :rows="speciesHours"
                  :caption="t('stats.speciesHoursCaption')"
                  :from="range.from"
                  :to="range.to"
                  label-width="7.5rem"
                />
              </section>

              <UCollapsible v-if="weather" v-model:open="weatherOpen" class="detail:order-last">
                <UButton
                  :label="t('stats.byWeather')"
                  :trailing-icon="weatherOpen ? 'i-ph-caret-up' : 'i-ph-caret-down'"
                  color="neutral"
                  variant="link"
                  class="text-highlighted px-0"
                />
                <template #content>
                  <div class="space-y-3 pt-2">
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
                  </div>
                </template>
              </UCollapsible>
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
  formatHour,
  formatList,
  formatNumber,
  formatMonth,
  formatShortDay,
  lowercase,
  monthNames,
  sunriseGapLabel,
  formatTemperature,
  temperatureBandLabel,
} = useFormat();
useHead({ title: () => `${t('nav.stats')} · Oizo` });

// The season first: a week is too short to tell who comes, and the today page already shows the last days.
const period = ref<Period>('season');
const periods = computed(() => [
  { label: t('stats.periods.week'), value: 'week' },
  { label: t('stats.periods.season'), value: 'season' },
  { label: t('stats.periods.year'), value: 'year' },
]);

// Computed in the browser: the period starts at midnight where they are.
const now = ref(new Date());
const since = computed(() => periodStart(period.value, now.value).toISOString());
const site = useSiteQuery();
const { data: sites } = useSites();
const selected = computed(() => sites.value.find(item => item.id === site.value));
const { data, error, refresh } = useFetch<StatsData>('/api/stats', { query: { since, site }, server: false });

const firstVisitAt = computed(() => data.value?.firstVisitAt ?? null);
// The first day shown: not before the first visit ever.
const from = computed(() => shownStart(period.value, firstVisitAt.value, now.value));
// The season's name, once a site says which hemisphere it is in.
const seasonName = computed(() => {
  const latitude = data.value?.sites[0]?.latitude;
  const season = period.value === 'season' && latitude !== undefined ? seasonOf(now.value, latitude) : null;
  return season && t(`stats.seasons.${season}`);
});

// The window compared with, when there were visits then; moved on the hour only, not to fetch it again every minute.
const hour = computed(() => new Date(now.value).setMinutes(0, 0, 0));
const comparison = computed(() => comparisonWindow(period.value, firstVisitAt.value, new Date(hour.value)));
const comparisonKey = computed(() =>
  comparison.value
    ? [comparison.value.from.toISOString(), comparison.value.to.toISOString(), site.value ?? ''].join('/')
    : null,
);
const { data: compared } = useAsyncData(
  'stats-compared',
  async () => {
    const [window, key] = [comparison.value, comparisonKey.value];
    if (!window) return null;
    const stats = await $fetch<StatsData>('/api/stats', {
      query: { since: window.from.toISOString(), until: window.to.toISOString(), site: site.value },
    });
    return { key, stats };
  },
  { watch: [comparisonKey], server: false },
);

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
const newFrom = computed(() => newSince(from.value, firstVisitAt.value));
const headline = computed(() => {
  if (!data.value) return null;
  if (!visits.value.length) return t('stats.empty');
  return dayHeadline({
    visits: visits.value.length,
    highlight: highlightOf(data.value.species, visits.value, newFrom.value),
  });
});

// What it was in the window compared with; nothing while the one of another period is still there.
const before = computed(() => {
  const window = comparison.value;
  const stats = compared.value?.key === comparisonKey.value ? compared.value?.stats : null;
  return window && stats?.visits.length ? { window, stats } : null;
});
const figures = computed(() => {
  const change =
    before.value && relativeChange(visits.value.length, before.value.stats.visits.length * before.value.window.scale);
  return [
    { label: t('nav.visits'), value: visits.value.length, note: change === null ? undefined : formatChange(change) },
    { label: t('nav.species'), value: ranking.value.length },
    { label: t('stats.maxCount'), value: maxBirds(visits.value).overall },
  ];
});
const comparedSpecies = computed(() =>
  before.value ? compareSpecies(ranking.value, topSpecies(before.value.stats), before.value.window.scale) : null,
);
const gone = computed(() => comparedSpecies.value?.gone ?? []);

// Day by day, by week or by month: a label every few bars, the last one's always; its count above each while there are
// few.
const timeline = computed(() => periodBars(visits.value, from.value, colors.value, now.value));
const timelineBars = computed((): StackedBar[] => {
  const { step, bars } = timeline.value;
  const count = bars.length;
  const every = step === 'month' ? 2 : count <= 7 ? 1 : count <= 21 ? 3 : 7;
  return bars.map((bar, index) => {
    const name =
      step === 'day'
        ? formatShortDay(bar.from)
        : step === 'week'
          ? formatDayRange(bar.from, bar.to)
          : formatMonth(bar.from);
    return {
      key: bar.from.getTime(),
      label:
        (count - 1 - index) % every
          ? ''
          : step === 'month'
            ? monthNames()[bar.from.getMonth()]
            : formatShortDay(bar.from),
      title: [name, t('summary.visits', { count: bar.visits }), t('summary.species', { count: bar.species })].join(
        ' · ',
      ),
      parts: partsOf(bar),
      note: count <= 15 && bar.visits ? formatNumber(bar.visits) : undefined,
      // To the visits list, from the last day of the bar.
      to: bar.visits ? { path: '/visits', query: { day: dayKey(bar.to) } } : undefined,
    };
  });
});
// The busiest day (the days with visits only: without any, the camera may have been off).
const busiestDay = computed(() => {
  const active = visitsPerDay(visits.value, from.value, now.value).filter(day => day.value);
  if (active.length < 2) return null;
  const busiest = active.reduce((best, day) => (day.value > best.value ? day : best));
  return t('stats.busiestDay', {
    day: formatShortDay(busiest.date),
    visits: t('summary.visits', { count: busiest.value }),
  });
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

// The species as portraits, in the order of the ranking: new ones, those rare around the sites and those that come
// notably more or less than before are marked. On a phone, the first ones and those with a color, until asked.
const FIRST_SPECIES = 6;
const allSpecies = ref(false);
const species = computed(() => {
  if (!data.value) return [];
  const window = { from: from.value, to: now.value, sun: false };
  const marks = new Map(daySpecies(data.value, window, now.value).map(item => [item.id, item]));
  const covers = new Map(data.value.species.map(item => [item.id, item.coverId]));
  const firstSeen = new Map(data.value.species.map(item => [item.id, new Date(item.firstSeenAt)]));
  return ranking.value.map((item, index) => {
    const change = comparedSpecies.value?.changes.get(item.id);
    return {
      ...item,
      coverId: covers.get(item.id) ?? null,
      isNew: firstSeen.get(item.id)! >= newFrom.value,
      rarity: marks.get(item.id)?.rarity ?? null,
      change: change === undefined ? null : formatChange(change),
      extra: index >= FIRST_SPECIES && !colors.value.has(item.id),
    };
  });
});

// How far the period's days were from the seasonal normal, on average.
const normalSummary = computed(() => {
  const gap = data.value ? normalGaps(data.value, now.value).mean : null;
  if (gap === null) return undefined;
  return t(`stats.normalGap.${anomalyKind(gap)}`, { gap: formatTemperature(Math.abs(gap)) });
});

// Closed at first: a detail for the curious.
const weatherOpen = ref(false);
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
