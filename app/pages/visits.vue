<template>
  <div class="contents">
    <!-- Below 1100 px, the open detail view replaces the list. -->
    <UDashboardPanel id="visits" class="detail:w-96 detail:flex-none" :class="{ 'detail:flex hidden': inDetail }">
      <template #header>
        <AppNavbar :title="t('nav.visits')" site />
      </template>

      <template #body>
        <div class="flex shrink-0 items-center gap-2">
          <UTabs v-model="filter" :items="filters" :content="false" size="sm" class="min-w-0 grow" />
          <!-- Back to a day of the notebook: the list then starts at its last visit. -->
          <DayPicker
            :model-value="until"
            :title="t('visits.goToDay')"
            :max="today"
            align="end"
            @update:model-value="goToDay"
          >
            <UButton
              icon="i-ph-calendar-blank"
              color="neutral"
              :variant="until ? 'subtle' : 'ghost'"
              :aria-label="t('visits.goToDay')"
            />
          </DayPicker>
        </div>
        <div v-if="speciesId || until" class="flex flex-wrap gap-2">
          <UButton
            v-if="speciesId"
            :label="t('visits.speciesFilter', { species: speciesName ?? '…' })"
            trailing-icon="i-ph-x"
            :to="{ path: '/visits', query: without('species') }"
            color="neutral"
            variant="subtle"
            size="sm"
          />
          <UButton
            v-if="until"
            :label="t('visits.until', { day: formatDate(dayDate!, { weekday: false }) })"
            trailing-icon="i-ph-x"
            :to="{ path: '/visits', query: without('day') }"
            color="neutral"
            variant="subtle"
            size="sm"
            data-until
          />
        </div>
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

        <UEmpty
          v-else-if="!days.length"
          icon="i-ph-list-bullets"
          :description="t(until ? 'visits.noneUntil' : 'visits.none')"
        />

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
          <!-- The notebook goes on: the older visits come when the end of the list is reached, or asked for. -->
          <UButton
            v-if="more"
            ref="older"
            :label="t('visits.older')"
            :loading="status === 'pending'"
            color="neutral"
            variant="subtle"
            block
            data-older
            @click="showOlder"
          />
        </div>
      </template>
    </UDashboardPanel>

    <NuxtPage />
  </div>
</template>

<script setup lang="ts">
import type { ComponentPublicInstance } from 'vue';

// A main tab: kept aside when another is shown, and found again as it was left (see `useRefresh`).
definePageMeta({ keepalive: true });
// Nuxt gives no name to a page with an index child, and an unnamed page is not kept aside once a page that is not kept
// (the settings, the weather) has been shown.
defineOptions({ name: 'VisitsPage' });
const t = useTranslate();
const { formatDate, formatGap } = useFormat();
const route = useRoute();
const inDetail = computed(() => route.path.replace(/\/$/, '') !== '/visits');

const { mayEdit } = useUserSession();
const filter = ref(
  route.query.filter === 'to-review' && mayEdit.value
    ? 'review'
    : route.query.filter === 'favorites'
      ? 'starred'
      : 'all',
);
// Observers review nothing: the list goes back to all visits if the account becomes one.
watch(mayEdit, value => !value && filter.value === 'review' && (filter.value = 'all'));
// Loaded in the browser: hours follow its time zone, not the server's.
const speciesId = computed(() => Number(route.query.species) || undefined);

// A day to go back to (`?day=2026-12-08`, which a day of the statistics leads to): the list starts at its last visit.
// The day is the browser's, as everywhere in the list.
const until = computed(() => {
  const value = route.query.day;
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : undefined;
});
const dayDate = computed(() => {
  if (!until.value) return undefined;
  const [year, month, date] = until.value.split('-').map(Number) as [number, number, number];
  return new Date(year, month - 1, date);
});
const before = computed(() => {
  if (!dayDate.value) return undefined;
  const next = new Date(dayDate.value);
  next.setDate(next.getDate() + 1);
  return next.toISOString();
});
const today = computed(() => dayKey(new Date()));
/** The route's parameters without one of them: what closing a filter leads to. */
const without = (key: string) => Object.fromEntries(Object.entries(route.query).filter(([name]) => name !== key));
const goToDay = (value: string | undefined) => {
  if (!value) return;
  // Today is where the list starts anyway.
  navigateTo({ path: '/visits', query: value >= today.value ? without('day') : { ...without('day'), day: value } });
};

// The list grows by pages as it is scrolled; anything that changes what it lists starts it again.
const PAGE = 100;
const size = ref(PAGE);
const site = useSiteQuery();
const {
  data: visits,
  error,
  status,
  refresh,
} = useFetch<Visit[]>('/api/visits', {
  key: 'visits',
  query: {
    species: speciesId,
    site,
    before,
    limit: size,
    review: computed(() => (filter.value === 'review' ? '1' : undefined)),
    favorite: computed(() => (filter.value === 'starred' ? '1' : undefined)),
  },
  server: false,
  default: () => [],
});

useVisitEvents(() => refresh());
// The list as it opens is kept on the device; not one narrowed down, nor what was scrolled to.
const loaded = useKept(
  'visits',
  { data: visits, status },
  {
    params: () =>
      filter.value === 'all' && !speciesId.value && !before.value && size.value === PAGE ? [site.value] : null,
  },
);

watch([filter, speciesId, until, site], () => (size.value = PAGE));
// A full answer may have older visits behind it.
const more = computed(() => visits.value.length >= size.value && size.value < MOST_VISITS);
const showOlder = () => {
  if (status.value !== 'pending' && more.value) size.value = Math.min(size.value + PAGE, MOST_VISITS);
};
const older = useTemplateRef<ComponentPublicInstance>('older');
useIntersectionObserver(
  () => older.value?.$el as HTMLElement | undefined,
  ([entry]) => entry?.isIntersecting && showOlder(),
);

// The filtered species' name, read from a visit of the list: each one has it among its species.
const speciesName = computed(
  () => visits.value.flatMap(visit => visit.species).find(item => item.id === speciesId.value)?.name,
);

// Where the detail view sits next to the list, the latest visit opens by itself rather than leaving that side empty.
const wide = useDetailScreen();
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
  ...(mayEdit.value ? [{ label: t('visits.filters.review'), value: 'review' }] : []),
  { label: t('visits.filters.starred'), value: 'starred' },
]);
</script>
