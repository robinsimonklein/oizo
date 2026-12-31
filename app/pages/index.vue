<template>
  <UDashboardPanel id="today">
    <template #header>
      <AppNavbar :title="t('nav.today')" site />
    </template>

    <template #body>
      <div class="detail:mx-auto detail:w-full detail:max-w-7xl">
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

        <!-- The day and the sun follow the browser's clock and time zone: nothing of it is rendered by the server. -->
        <ClientOnly>
          <!-- On a wide screen, the whole weather stands next to the camera and the day, and stays in view: up to its
               end when it is taller than the window. -->
          <div
            class="mx-auto grid max-w-3xl grid-cols-1 gap-y-6"
            :class="{
              'detail:max-w-none detail:grid-cols-[minmax(0,5fr)_minmax(0,3fr)] detail:gap-x-8': placed || unplaced,
            }"
          >
            <div class="flex flex-col gap-4 empty:hidden" :class="{ 'detail:col-span-2': placed || unplaced }">
              <SeedReserveAlert />
            </div>
            <div class="min-w-0 space-y-6">
              <section class="space-y-2.5" :aria-label="t('today.now')">
                <CameraSnapshot>
                  <p
                    v-if="activity"
                    class="bg-default/90 text-highlighted flex max-w-full items-center gap-2 rounded-md px-2.5 py-1 text-sm backdrop-blur"
                  >
                    <span class="bg-primary size-2 shrink-0 animate-pulse rounded-full" />
                    <span class="truncate">{{ activity }}</span>
                  </p>
                </CameraSnapshot>
                <template v-if="placed && !wide">
                  <WeatherStrip v-if="weatherLoaded" :site="placed" :weather="weather ?? null" :now="now" />
                  <USkeleton v-else class="h-13.5 rounded-xl" />
                </template>
                <SitePositionInvite v-else-if="unplaced && !wide" :site="unplaced" @place="placing = true" />
              </section>

              <div class="min-w-0 space-y-6" :data-visits="ready ? current.length : undefined">
                <UAlert v-if="error" color="error" variant="subtle" :title="t('visits.loadFailed')" />
                <LoadingSkeleton v-else-if="!ready" kind="thread" :count="4" />
                <template v-else>
                  <header class="space-y-1">
                    <p class="text-muted text-sm">
                      <template v-if="day.over"><DayLabel :at="day.from" /> · </template>
                      <NuxtTime
                        :datetime="day.from"
                        :locale="intlLocale"
                        weekday="long"
                        day="numeric"
                        month="long"
                        class="inline-block first-letter:uppercase"
                      />
                      <template v-if="selected"> · {{ selected.name }}</template>
                    </p>
                    <template v-if="headline">
                      <h2 class="text-highlighted text-2xl leading-tight font-semibold tracking-tight text-balance">
                        {{ headline.title }}
                      </h2>
                      <p v-if="headline.line" class="text-[0.9375rem]">{{ headline.line }}</p>
                    </template>
                  </header>

                  <DayThread v-if="current.length" :entries="entries" :site="manySites" />
                  <template v-else>
                    <!-- Nobody yet: the day before in a few lines, or the last visit known when it had none. -->
                    <DayRecap
                      v-if="!day.over && before.length"
                      :day="previous"
                      :visits="before"
                      :standouts="standouts"
                      :site="manySites"
                    />
                    <section v-else-if="lastVisit" class="space-y-1">
                      <h2 v-if="!day.over" class="text-highlighted text-[1.0625rem] font-semibold">
                        {{ t('today.noneYesterday') }}
                      </h2>
                      <ULink :to="`/visits/${lastVisit.id}`" class="text-toned inline-flex items-center gap-1 text-sm">
                        <span>{{ lastKnown }}</span>
                        <UIcon name="i-ph-caret-right" class="size-4 shrink-0" />
                      </ULink>
                    </section>
                    <UEmpty v-else icon="i-ph-bird" :description="t('visits.none')" />
                  </template>
                </template>
              </div>
            </div>

            <section
              v-if="placed && wide"
              ref="aside"
              class="sticky self-start"
              :style="{ top: `min(0px, calc(100dvh - 7rem - ${asideHeight}px))` }"
              :aria-label="t('weather.title')"
              data-weather
            >
              <SiteWeather
                v-if="weatherLoaded"
                :site="placed"
                :weather="weather ?? null"
                :visits="known ? visits : null"
                card
              />
              <USkeleton v-else class="h-160 rounded-xl" />
            </section>
            <SitePositionInvite
              v-else-if="unplaced && wide"
              :site="unplaced"
              class="sticky top-0 self-start"
              card
              @place="placing = true"
            />
          </div>
          <SitePositionModal v-if="isAdmin && place" v-model:open="placing" :site="place" @saved="placing = false" />
        </ClientOnly>
      </div>
    </template>
  </UDashboardPanel>
</template>

<script setup lang="ts">
// A main tab: kept aside when another is shown, and found again as it was left (see `useRefresh`).
definePageMeta({ keepalive: true });
const t = useTranslate();
useHead({ title: () => t('nav.today') });
const { formatClock, formatDate, formatGap, formatList, formatTime, intlLocale, lowercase } = useFormat();

// For an administrator, a reminder until the wizard has been completed.
const { isAdmin } = useUserSession();
const { data: settings } = useFetch<PublicSettings>('/api/settings', {
  key: 'settings',
  server: false,
  immediate: isAdmin.value,
});
// Kept as last known, so that the reminder does not push the page down once the settings are there.
const lastUnconfigured = useKeptAnswer<boolean>('unconfigured');
const unconfigured = computed(() => {
  if (!isAdmin.value) return false;
  return settings.value ? !(settings.value.mqttUrl && settings.value.frigateUrl) : lastUnconfigured.read([]);
});
watch(unconfigured, value => settings.value && lastUnconfigured.write([], !!value));

// In the browser: the day depends on its clock and time zone.
const now = ref(new Date());

const site = useSiteQuery();
const { data: sites } = useSites();
const { cameras } = useCameras();
const selected = computed(() => sites.value.find(item => item.id === site.value));
// The site of each visit is named while several are shown together.
const manySites = computed(() => !selected.value && sites.value.length > 1);
const { place, placed, weather, loaded: weatherLoaded } = useSiteWeather();

// Without a position, an administrator is invited to place it, where its weather would be. Among several sites, the one
// followed is only known with the cameras.
const placing = ref(false);
const unplaced = computed(() => {
  const known = !!selected.value || sites.value.length === 1 || !!cameras.value.length || loaded.value;
  return isAdmin.value && known && !placed.value ? place.value : undefined;
});

// On a wide screen, the whole weather, and how tall it is.
const wide = useDetailScreen();
const { height: asideHeight } = useElementSize(useTemplateRef('aside'));

// The day shown (today, or the day before until dawn) and the one before it.
// The visits are asked for from the earliest day this can lead to.
const since = computed(() => daysBefore(now.value, 2).toISOString());
const {
  data: visits,
  error,
  status,
  refresh,
} = useFetch<Visit[]>('/api/visits', {
  key: 'today-visits',
  query: { since, site },
  server: false,
  default: () => [],
});
// The species new, back or rare in these visits.
const {
  data: standouts,
  status: standoutsStatus,
  refresh: refreshStandouts,
} = useFetch<Standout[]>('/api/visits/standouts', {
  key: 'today-standouts',
  query: { since, site },
  server: false,
  default: () => [],
});
const onDay = { params: () => [since.value, site.value] };
const visitsKnown = useKept('today-visits', { data: visits, status }, onDay);
const standoutsKnown = useKept('today-standouts', { data: standouts, status: standoutsStatus }, onDay);
const known = computed(() => visitsKnown.value && standoutsKnown.value);
// What the server itself has said since the page opened.
const visitsLoaded = useLoaded(status);
const standoutsLoaded = useLoaded(standoutsStatus);
const loaded = computed(() => visitsLoaded.value && standoutsLoaded.value);

const started = computed(() => visitsBetween(visits.value, daysBefore(now.value, 0), now.value).length > 0);
const day = computed(() => shownDay(now.value, placed.value, started.value));
const previous = computed(() => daysBefore(day.value.from));
const current = computed(() => visitsBetween(visits.value, day.value.from, day.value.to));
const before = computed(() => visitsBetween(visits.value, previous.value, day.value.from));
const entries = computed(() => dayThread(current.value, day.value.sunrise, now.value, standouts.value));

// Without any visit yet, what the last days say: when the first bird usually comes, and the last visit known.
const waiting = computed(() => loaded.value && !error.value && !current.value.length);
const onPast = () => [day.value.from.getTime(), site.value];
const pastAnswer = useKeptAnswer<{ usual: number | null; last: Visit | null }>('today-past');
const keptPast = () => pastAnswer.read(onPast());
const {
  data: past,
  status: pastStatus,
  refresh: refreshPast,
} = useAsyncData(
  'today-past',
  async () => {
    // Before the visits have answered, what the device kept stays.
    if (!loaded.value) return keptPast() ?? null;
    if (!waiting.value) return null;
    const [stats, latest] = await Promise.all([
      $fetch<StatsData>('/api/stats', {
        query: {
          since: daysBefore(day.value.from, USUAL_DAYS).toISOString(),
          until: day.value.from.toISOString(),
          site: site.value,
        },
      }),
      $fetch<Visit[]>('/api/visits', { query: { site: site.value, before: day.value.from.toISOString(), limit: 1 } }),
    ]);
    const answer = { usual: usualFirstVisit(stats.visits, day.value.from), last: latest[0] ?? null };
    pastAnswer.write(onPast(), answer);
    return answer;
  },
  { server: false, watch: [waiting, site, () => day.value.from.getTime()] },
);
// Nothing is said of the wait before they have answered (or failed): the page would change under the eyes.
const ready = computed(() => {
  if (!known.value) return false;
  if (current.value.length || past.value) return true;
  return loaded.value && (!waiting.value || pastStatus.value === 'error');
});
const lastVisit = computed(() => past.value?.last ?? null);

const lastKnown = computed(() => {
  if (!lastVisit.value) return '';
  return t('today.lastKnown', {
    species: visitSpeciesLabel(t, formatList, lastVisit.value),
    day: lowercase(formatDate(lastVisit.value.startedAt)),
    time: formatTime(lastVisit.value.startedAt),
  });
});

const headline = computed((): { title: string; line?: string } | null => {
  if (!current.value.length) {
    // Nothing ever: said once, under the date.
    if (!lastVisit.value) return null;
    if (day.value.over) return { title: t('today.noneYesterday') };
    if (isEvening(now.value, day.value)) return { title: t('today.noBird') };
    const usual = past.value?.usual ?? null;
    const outlook = firstVisitOutlook(usual, now.value);
    if (outlook === 'unknown') return { title: t('today.late') };
    const time = formatClock(usual!);
    return outlook === 'expected'
      ? { title: t('today.expected', { time }), line: t('today.expectedHint') }
      : { title: t('today.late'), line: t('today.lateHint', { time }) };
  }

  const species = speciesOfVisits(current.value).length;
  const title = [
    t('summary.visits', { count: current.value.length }),
    ...(species ? [t('summary.species', { count: species })] : []),
  ].join(', ');
  return { title, line: dayLine.value };
});

// Under the count: the day against the one before once it draws to an end, otherwise how long ago the last bird left.
const dayLine = computed(() => {
  const list = current.value;
  if (day.value.over) {
    const starts = list.map(({ startedAt }) => startedAt).toSorted();
    return starts.length > 1
      ? t('today.range', { from: formatTime(starts[0]!), to: formatTime(starts.at(-1)!) })
      : undefined;
  }
  if (list.some(visit => !visit.endedAt)) return t('today.lastIsThere');
  if (isEvening(now.value, day.value) && before.value.length) {
    // The day before up to the same time.
    const sameTime = new Date(previous.value);
    sameTime.setHours(now.value.getHours(), now.value.getMinutes());
    const gap = list.length - visitsBetween(before.value, previous.value, sameTime).length;
    if (!gap) return t('today.compared.same');
    return t(gap > 0 ? 'today.compared.more' : 'today.compared.fewer', { count: Math.abs(gap) });
  }
  const left = Math.max(...list.map(visit => Date.parse(visit.endedAt!)));
  return t('today.lastAgo', { gap: formatGap(Math.max(1, Math.round((now.value.getTime() - left) / MINUTE))) });
});

// Over the camera's image: the birds there on its site. Nothing without any: the image says it, and Frigate may have
// missed one.
const activity = computed(() => {
  // Said of now: never from what the device kept.
  if (!visitsLoaded.value) return null;
  const there = visits.value.find(visit => !visit.endedAt && visit.siteId === place.value?.id);
  if (!there) return null;
  const names = there.species.flatMap(item => item.name ?? []);
  return names.length ? formatList(names) : t('visits.inProgress');
});

// Durations ("3 min ago") follow the clock; the visits follow the events.
useRefresh(() => (now.value = new Date()), 30_000);
useVisitEvents(() => {
  now.value = new Date();
  refresh();
  refreshStandouts();
  if (waiting.value) refreshPast();
});
</script>
