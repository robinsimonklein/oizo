<template>
  <div class="contents">
    <!-- Below 1100 px, the open detail view replaces the notebook. -->
    <UDashboardPanel id="species" :class="{ 'detail:flex hidden': inDetail }">
      <template #header>
        <AppNavbar :title="t('nav.species')" site />
      </template>

      <template #body>
        <UAlert v-if="error" color="error" variant="subtle" :title="t('species.loadFailed')" />
        <UEmpty
          v-else-if="loaded && !species.length"
          variant="naked"
          icon="i-ph-bird"
          :description="t('species.empty')"
          class="flex-1"
        />

        <LoadingSkeleton v-else-if="!loaded" kind="portraits" :count="12" />

        <template v-else>
          <header class="flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
            <div>
              <h2 class="text-highlighted text-2xl font-semibold tracking-tight sm:text-3xl">
                {{ t('species.seen', { count: species.length }) }}
              </h2>
              <i18n-t keypath="species.since" scope="global" tag="p" class="text-muted mt-1 text-sm">
                <template #day>
                  <NuxtTime :datetime="firstSeen" :locale="intlLocale" day="numeric" month="long" />
                </template>
              </i18n-t>
            </div>
            <UTabs v-model="sort" :items="sorts" :content="false" size="sm" />
          </header>

          <ul class="grid grid-cols-[repeat(auto-fill,minmax(6rem,1fr))] gap-x-4 gap-y-6">
            <li v-for="item in sorted" :key="item.id">
              <SpeciesPortrait
                :id="item.id"
                :name="item.name"
                :cover-id="item.coverId"
                :rarity="item.rarity"
                :active="String(item.id) === openId"
              >
                <span v-if="sort === 'recent'" class="inline-block first-letter:uppercase">{{ lastSeen(item) }}</span>
                <template v-else>{{ t('summary.visits', { count: item.visits }) }}</template>
                <UIcon
                  v-if="!item.sure"
                  name="i-ph-warning"
                  class="text-warning ms-1 size-3.5 align-[-2px]"
                  :aria-label="t('visits.toReview')"
                />
              </SpeciesPortrait>
            </li>
          </ul>
        </template>
      </template>
    </UDashboardPanel>

    <NuxtPage />
  </div>
</template>

<script setup lang="ts">
// A main tab: kept aside when another is shown, and found again as it was left (see `useRefresh`).
definePageMeta({ keepalive: true });
const t = useTranslate();
const { locale } = useI18n();
const { formatShortDay, intlLocale } = useFormat();
useHead({ title: () => `${t('nav.species')} · Oizo` });

const route = useRoute();
const inDetail = computed(() => route.path.replace(/\/$/, '') !== '/species');
const openId = computed(() => ('id' in route.params ? String(route.params.id) : null));

const {
  data: species,
  error,
  status,
  refresh,
} = useFetch<SeenSpecies[]>('/api/species', {
  query: { site: useSiteQuery() },
  server: false,
  default: () => [],
});
useVisitEvents(() => refresh());
const loaded = useLoaded(status);

const sort = ref('visits');
const sorts = computed(() => [
  { label: t('species.sorts.visits'), value: 'visits' },
  { label: t('species.sorts.recent'), value: 'recent' },
  { label: t('species.sorts.name'), value: 'name' },
]);

// The day the notebook began: the first sighting of all.
const firstSeen = computed(() =>
  species.value.reduce((first, item) => (item.firstSeen < first ? item.firstSeen : first), species.value[0]!.firstSeen),
);
// "Today", "yesterday", otherwise a short date.
const lastSeen = (item: SeenSpecies) => {
  const day = describeDay(locale.value, item.lastSeen);
  return day.relative ? day.text : formatShortDay(item.lastSeen);
};

const sorted = computed(() => {
  const compare = compareNames(locale.value);
  return [...species.value].sort((a, b) => {
    if (sort.value === 'recent') return b.lastSeen.localeCompare(a.lastSeen);
    if (sort.value === 'name') return compare(a.name, b.name);
    return b.visits - a.visits || compare(a.name, b.name);
  });
});
</script>
