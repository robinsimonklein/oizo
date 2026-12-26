<template>
  <UDashboardPanel id="today">
    <template #header>
      <AppNavbar :title="t('nav.today')" site />
    </template>

    <template #body>
      <div>
        <UAlert
          v-if="unconfigured"
          color="warning"
          variant="subtle"
          icon="i-ph-plug"
          class="mb-4"
          :title="t('today.unconfigured')"
          :actions="[{ label: t('today.configure'), to: '/welcome', color: 'warning', variant: 'solid' }]"
        />
        <PhoneSetupBanner class="mb-4" />
        <SitePositionBanner class="mb-4" />

        <!-- The day, its hours and the sun follow the browser's clock and time zone: nothing of it is rendered by the server. -->
        <ClientOnly>
          <div class="flex flex-col gap-8 sm:gap-10">
            <SeedReserveAlert />
            <!-- Right now: the camera, who came last, and the conditions on the site (next to the camera on a wide screen). -->
            <div
              class="grid grid-cols-1 gap-x-4 gap-y-6 sm:gap-y-8"
              :class="{ 'detail:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]': placed }"
            >
              <section :class="{ 'detail:max-w-3xl': !placed }" :aria-label="t('today.now')">
                <CameraSnapshot>
                  <p
                    v-if="activity"
                    class="bg-default/90 text-highlighted flex max-w-full items-center gap-2 rounded-md px-2.5 py-1 text-sm backdrop-blur"
                  >
                    <span v-if="activity.live" class="bg-primary size-2 shrink-0 animate-pulse rounded-full" />
                    <span class="truncate">{{ activity.text }}</span>
                  </p>
                </CameraSnapshot>
              </section>

              <section class="space-y-3" :class="{ 'detail:col-span-2': placed }">
                <header class="flex items-baseline justify-between gap-2">
                  <h2 class="text-highlighted text-sm font-medium">{{ t('today.latest') }}</h2>
                  <ULink v-if="latest.length" to="/visits" class="text-sm">{{ t('today.allVisits') }}</ULink>
                </header>
                <UAlert v-if="error" color="error" variant="subtle" :title="t('visits.loadFailed')" />
                <LoadingSkeleton v-else-if="!latestLoaded" kind="cards" />
                <UEmpty v-else-if="!latest.length" icon="i-ph-bird" :description="t('visits.none')" />
                <!-- On a phone, a row to swipe through, out to the panel's edges so that the next card shows it scrolls. -->
                <ul
                  v-else
                  class="-mx-4 flex snap-x snap-mandatory scroll-px-4 [scrollbar-width:none] gap-3 overflow-x-auto px-4 sm:mx-0 sm:grid sm:grid-cols-3 sm:gap-y-4 sm:overflow-visible sm:px-0 xl:grid-cols-6"
                >
                  <li v-for="visit in latest" :key="visit.id" class="w-40 shrink-0 snap-start sm:w-auto">
                    <VisitCard :visit="visit" :site="!selected && sites.length > 1" />
                  </li>
                </ul>
              </section>

              <SiteConditions
                v-if="placed"
                class="detail:col-start-2 detail:row-start-1"
                :site="placed"
                :weather="weather ?? null"
                :rainfall="rainfall"
                :normal="normal"
                :now="now"
              />
            </div>

            <!-- The day: what stands out, its figures, its hours and its species. -->
            <section class="space-y-6">
              <header>
                <p class="text-muted text-sm">
                  <template v-if="!isToday"><DayLabel :at="days.window.from" /> · </template>
                  <NuxtTime
                    :datetime="days.window.from"
                    :locale="intlLocale"
                    weekday="long"
                    day="numeric"
                    month="long"
                    class="inline-block first-letter:uppercase"
                  />
                  <template v-if="selected"> · {{ selected.name }}</template>
                </p>
                <h2 class="text-highlighted mt-1 text-2xl font-semibold tracking-tight text-balance sm:text-3xl">
                  <template v-if="summary">{{ dayHeadline(summary) }}</template>
                  <USkeleton v-else class="h-8 w-64" />
                </h2>
                <KeyFigures v-if="summary?.visits" :figures="figures" class="mt-4" />
                <LoadingSkeleton v-else-if="!summary" kind="figures" :count="2" class="mt-4" />
              </header>

              <template v-if="summary?.visits && stats">
                <!-- No legend: the portraits below carry the colors of the bars. -->
                <div>
                  <DayHours :hours="hours" :window="days.window" :colors="colors" :now="now" />
                  <p v-if="summary.peak" class="text-muted mt-2 text-sm">
                    {{
                      t('today.peak', {
                        from: formatHour(summary.peak.hour),
                        to: formatHour(summary.peak.hour + 1),
                        visits: t('summary.visits', { count: summary.peak.visits }),
                      })
                    }}
                  </p>
                </div>

                <div v-if="species.length" class="space-y-3">
                  <h3 class="text-highlighted text-sm font-medium">{{ t('today.species') }}</h3>
                  <DaySpeciesList :species="species" :colors="colors" />
                </div>
              </template>
              <LoadingSkeleton v-else-if="!summary" kind="charts" :count="1" />
            </section>
          </div>
        </ClientOnly>
      </div>
    </template>
  </UDashboardPanel>
</template>

<script setup lang="ts">
// A main tab: kept aside when another is shown, and found again as it was left (see `useRefresh`).
definePageMeta({ keepalive: true });
const t = useTranslate();
useHead({ title: () => `${t('nav.today')} · Oizo` });
const { dayHeadline, formatGap, formatHour, formatList, intlLocale } = useFormat();

// For an administrator, a reminder until the wizard has been completed.
const { isAdmin } = useUserSession();
const { data: settings } = useFetch<PublicSettings>('/api/settings', {
  key: 'settings',
  server: false,
  immediate: isAdmin.value,
});
const unconfigured = computed(
  () => isAdmin.value && settings.value && !(settings.value.mqttUrl && settings.value.frigateUrl),
);

// In the browser: the day and its hours depend on its clock and time zone.
const now = ref(new Date());

const site = useSiteQuery();
const { data: sites } = useSites();
const cameras = useCameras();
const selected = computed(() => sites.value.find(item => item.id === site.value));
// The site whose sun and weather the page follows: the selected one, otherwise the one of the camera shown.
const place = computed(
  () => selected.value ?? sites.value.find(item => item.id === cameras.value[0]?.siteId) ?? sites.value[0],
);
const placed = computed(() => {
  const { name, latitude, longitude, id } = place.value ?? {};
  return id !== undefined && latitude != null && longitude != null ? { id, name: name!, latitude, longitude } : null;
});

// The day shown: today, or the day before until dawn.
const days = computed(() => summaryDays(now.value, placed.value));
const isToday = computed(() => days.value.window.from.toDateString() === now.value.toDateString());
// The visits since the day before, for comparison; all sites together when none is selected.
const since = computed(() => {
  const midnight = new Date(days.value.window.from);
  midnight.setHours(0, 0, 0, 0);
  midnight.setDate(midnight.getDate() - 1);
  return midnight.toISOString();
});
const { data: stats, refresh: refreshStats } = useFetch<StatsData>('/api/stats', {
  key: 'today-stats',
  query: { since, site },
  server: false,
});
const {
  data: visits,
  error,
  status: latestStatus,
  refresh: refreshLatest,
} = useFetch<Visit[]>('/api/visits', {
  key: 'latest-visits',
  query: { site },
  server: false,
  default: () => [],
});
const { data: weather, refresh: refreshWeather } = useAsyncData(
  'today-weather',
  async () => (placed.value ? await $fetch<Weather | null>(`/api/sites/${placed.value.id}/weather`) : null),
  { server: false, watch: [() => placed.value?.id] },
);

// Today on the site against its seasonal normal: the day of the browser, from midnight to midnight.
const { data: normal, refresh: refreshNormal } = useAsyncData(
  'today-normal',
  async () => {
    if (!placed.value) return null;
    const from = new Date(now.value);
    from.setHours(0, 0, 0, 0);
    const to = new Date(from);
    to.setDate(to.getDate() + 1);
    return await $fetch<DayNormal | null>(`/api/sites/${placed.value.id}/normal`, {
      query: { from: from.toISOString(), to: to.toISOString(), day: calendarDay(from) },
    });
  },
  { server: false, watch: [() => placed.value?.id, () => now.value.toDateString()] },
);

const summary = computed(() => (stats.value ? summarizeDay(stats.value, days.value, now.value) : null));
const hours = computed(() => dayHours(stats.value?.visits ?? [], days.value.window, now.value));
const species = computed(() => (stats.value ? daySpecies(stats.value, days.value.window, now.value) : []));
// Six of the day's species are colored, in the bars as in the portraits: the usual ones their own color, then the
// most seen.
const colors = computed(() =>
  speciesColors(
    species.value.map(item => item.id),
    colorSlots(stats.value?.species ?? []),
  ),
);

const figures = computed(() => {
  if (!summary.value) return [];
  const { visits: count, previousVisits } = summary.value;
  const note =
    previousVisits === null
      ? undefined
      : count === previousVisits
        ? t('today.compared.same')
        : t(count > previousVisits ? 'today.compared.more' : 'today.compared.fewer', {
            count: Math.abs(count - previousVisits),
          });
  return [
    { label: t('nav.visits'), value: count, note },
    { label: t('nav.species'), value: summary.value.species },
  ];
});

// Rain since midnight on the site, from its weather hours.
const rainfall = computed(() => {
  if (!stats.value || !placed.value) return null;
  const midnight = new Date(now.value).setHours(0, 0, 0, 0);
  const hoursOfDay = stats.value.weather.filter(
    hour => hour.siteId === placed.value!.id && Date.parse(hour.time) >= midnight,
  );
  return hoursOfDay.length ? hoursOfDay.reduce((sum, hour) => sum + (hour.precipitation ?? 0), 0) : null;
});

const latest = computed(() => visits.value.slice(0, 6));
const latestLoaded = useLoaded(latestStatus);

// Over the camera's image: the visit in progress on its site, or how long ago the last one ended.
const activity = computed(() => {
  const last = visits.value.find(visit => !place.value || visit.siteId === place.value.id);
  if (!last) return null;
  if (!last.endedAt) {
    const names = last.species.flatMap(item => item.name ?? []);
    return { live: true, text: names.length ? formatList(names) : t('visits.inProgress') };
  }
  const minutes = Math.round((now.value.getTime() - Date.parse(last.endedAt)) / 60_000);
  if (minutes >= 12 * 60) return null;
  return { live: false, text: t('today.lastVisit', { gap: formatGap(Math.max(1, minutes)) }) };
});

// Durations ("3 min ago") follow the clock; the visits follow the events.
useRefresh(() => (now.value = new Date()), 30_000);
useVisitEvents(() => {
  now.value = new Date();
  refreshStats();
  refreshLatest();
});
useRefresh(refreshWeather, 5 * 60_000);
useRefresh(refreshNormal, 60 * 60_000);
</script>
