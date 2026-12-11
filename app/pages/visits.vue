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
          trailing-icon="i-lucide-x"
          to="/visits"
          color="neutral"
          variant="subtle"
          size="sm"
          class="self-start"
        />
        <UButton
          v-if="filter === 'review' && visits.length"
          :label="t('visits.reviewOneByOne')"
          icon="i-lucide-list-checks"
          to="/visits/review"
          size="sm"
          class="self-start"
        />
        <UAlert v-if="error" color="error" variant="subtle" :title="t('visits.loadFailed')" />

        <UEmpty v-else-if="!days.length" icon="i-lucide-list" :description="t('visits.none')" />

        <section v-for="day in days" v-else :key="day.key" class="space-y-2">
          <h2 class="text-muted text-xs font-medium"><DayLabel :at="day.visits[0]!.startedAt" /></h2>
          <ul class="divide-default border-default divide-y overflow-hidden rounded-lg border">
            <li v-for="visit in day.visits" :key="visit.id">
              <VisitRow :visit="visit" />
            </li>
          </ul>
        </section>
      </template>
    </UDashboardPanel>

    <NuxtPage />
  </div>
</template>

<script setup lang="ts">
const t = useTranslate();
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

useRefresh(refresh, 30_000);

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

const days = computed(() => {
  const groups: { key: string; visits: Visit[] }[] = [];
  for (const visit of visits.value) {
    // The day in the browser's time zone.
    const key = new Date(visit.startedAt).toDateString();
    if (groups.at(-1)?.key !== key) groups.push({ key, visits: [] });
    groups.at(-1)!.visits.push(visit);
  }
  return groups;
});
const filters = computed(() => [
  { label: t('visits.filters.all'), value: 'all' },
  { label: t('visits.filters.review'), value: 'review' },
  { label: t('visits.filters.starred'), value: 'starred' },
]);
</script>
