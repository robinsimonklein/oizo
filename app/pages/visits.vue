<template>
  <div class="contents">
    <!-- Below 1100 px, the open detail view replaces the list. -->
    <UDashboardPanel id="visits" class="detail:w-96 detail:flex-none" :class="{ 'detail:flex hidden': inDetail }">
      <template #header>
        <AppNavbar :title="t('nav.visits')" site />
      </template>

      <template #body>
        <UTabs v-model="filter" :items="filters" :content="false" size="sm" class="shrink-0" />
        <UButton
          v-if="speciesId"
          :label="t('visits.speciesFilter', { species: speciesName ?? '…' })"
          trailing-icon="i-ph-x"
          to="/visits"
          color="neutral"
          variant="subtle"
          size="sm"
          class="self-start"
        />
        <UButton
          v-if="filter === 'review' && visits.length"
          :label="t('visits.reviewOneByOne')"
          icon="i-ph-list-checks"
          to="/visits/review"
          size="sm"
          class="self-start"
        />
        <UAlert v-if="error" color="error" variant="subtle" :title="t('visits.loadFailed')" />

        <LoadingSkeleton v-else-if="!loaded" kind="rows" :count="8" />

        <UEmpty v-else-if="!days.length" icon="i-ph-list-bullets" :description="t('visits.none')" />

        <div v-else class="space-y-6">
          <section v-for="day in days" :key="day.key" class="space-y-1">
            <header class="flex items-baseline justify-between gap-2 px-1">
              <h2 class="text-highlighted text-sm font-medium"><DayLabel :at="day.visits[0]!.startedAt" /></h2>
              <p class="text-muted text-xs tabular-nums">
                {{ t('summary.visits', { count: day.visits.length }) }}
                <template v-if="day.species"> · {{ t('summary.species', { count: day.species }) }}</template>
              </p>
            </header>
            <DayStrip :visits="day.visits" class="px-1 pt-1 pb-2" />
            <ul class="-mx-1">
              <template v-for="row in day.rows" :key="row.visit.id">
                <!-- A long quiet moment before this visit (the list goes back in time): said, not just skipped. -->
                <li
                  v-if="row.quiet"
                  class="text-dimmed flex items-center gap-2 py-1 ps-16 pe-2 text-xs tabular-nums"
                  aria-hidden="true"
                >
                  <span class="h-px grow bg-(--ui-border)" />{{ row.quiet }}<span class="h-px grow bg-(--ui-border)" />
                </li>
                <li><VisitRow :visit="row.visit" :site="manySites" /></li>
              </template>
            </ul>
          </section>
        </div>
      </template>
    </UDashboardPanel>

    <NuxtPage />
  </div>
</template>

<script setup lang="ts">
// A main tab: kept aside when another is shown, and found again as it was left (see `useRefresh`).
definePageMeta({ keepalive: true });
const t = useTranslate();
const { formatGap } = useFormat();
const route = useRoute();
const inDetail = computed(() => route.path.replace(/\/$/, '') !== '/visits');

const filter = ref(
  route.query.filter === 'to-review' ? 'review' : route.query.filter === 'favorites' ? 'starred' : 'all',
);
// Loaded in the browser: hours follow its time zone, not the server's.
const speciesId = computed(() => Number(route.query.species) || undefined);
const {
  data: visits,
  error,
  status,
  refresh,
} = useFetch<Visit[]>('/api/visits', {
  key: 'visits',
  query: {
    species: speciesId,
    site: useSiteQuery(),
    review: computed(() => (filter.value === 'review' ? '1' : undefined)),
    favorite: computed(() => (filter.value === 'starred' ? '1' : undefined)),
  },
  server: false,
  default: () => [],
});

useVisitEvents(() => refresh());
const loaded = useLoaded(status);

// The filtered species' name, read from a visit of the list: each one has it among its species.
const speciesName = computed(
  () => visits.value.flatMap(visit => visit.species).find(item => item.id === speciesId.value)?.name,
);

// Where the detail view sits next to the list, the latest visit opens by itself rather than leaving that side empty.
const wide = useMediaQuery('(min-width: 68.75rem)');
watchEffect(() => {
  const latest = visits.value[0];
  if (!wide.value || inDetail.value || status.value !== 'success' || !latest) return;
  navigateTo({ path: `/visits/${latest.id}`, query: route.query }, { replace: true });
});

// The visits day by day, with how many species each day saw (among the visits listed), and the hour or more without
// any bird before a visit, until the next one.
const QUIET = 60;
const days = computed(() => {
  const groups: { key: string; visits: Visit[]; species: number; rows: { visit: Visit; quiet?: string }[] }[] = [];
  for (const visit of visits.value) {
    // The day in the browser's time zone.
    const key = new Date(visit.startedAt).toDateString();
    if (groups.at(-1)?.key !== key) groups.push({ key, visits: [], species: 0, rows: [] });
    const group = groups.at(-1)!;
    const newer = group.visits.at(-1);
    const minutes = newer && (Date.parse(newer.startedAt) - Date.parse(visit.endedAt ?? visit.startedAt)) / 60_000;
    group.rows.push({
      visit,
      quiet: minutes && minutes >= QUIET ? t('visits.quiet', { gap: formatGap(Math.round(minutes)) }) : undefined,
    });
    group.visits.push(visit);
  }
  for (const group of groups) {
    group.species = new Set(group.visits.flatMap(visit => visit.species.flatMap(item => item.id ?? []))).size;
  }
  return groups;
});

// The site of each visit is named while several are listed together.
const { data: sites } = useSites();
const chosenSite = useSite();
const manySites = computed(() => !chosenSite.value && sites.value.length > 1);
const filters = computed(() => [
  { label: t('visits.filters.all'), value: 'all' },
  { label: t('visits.filters.review'), value: 'review' },
  { label: t('visits.filters.starred'), value: 'starred' },
]);
</script>
