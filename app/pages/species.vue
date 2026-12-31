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
              <p class="text-muted mt-1 text-sm">
                <i18n-t keypath="species.since" scope="global">
                  <template #day>
                    <NuxtTime :datetime="firstSeen" :locale="intlLocale" day="numeric" month="long" :year="sinceYear" />
                  </template>
                </i18n-t>
                <template v-if="newThisYear !== null">
                  · {{ t('species.newThisYear', { count: newThisYear }) }}</template
                >
              </p>
            </div>
            <UTabs v-model="sort" :items="sorts" :content="false" size="sm" />
          </header>

          <!-- The life list: each species where it first came, the latest first, year by year. -->
          <div v-if="sort === 'arrivals'" class="space-y-6" data-life-list>
            <section v-for="group in arrivals" :key="group.year" class="space-y-1">
              <h3 class="text-highlighted flex items-baseline justify-between text-sm font-medium">
                {{ group.year }}
                <span class="text-muted text-xs font-normal">{{
                  t('species.seen', { count: group.items.length })
                }}</span>
              </h3>
              <ol>
                <li v-for="item in group.items" :key="item.id">
                  <ULink
                    :to="`/species/${item.id}`"
                    class="hover:bg-muted flex items-center gap-3 rounded-lg p-2 -outline-offset-2"
                    active-class="bg-elevated"
                  >
                    <span class="text-muted w-6 shrink-0 text-end text-xs tabular-nums">{{ item.rank }}</span>
                    <VisitThumbnail :detection-id="item.coverId" class="size-10! rounded-full" />
                    <div class="min-w-0 grow">
                      <p class="text-highlighted truncate text-sm font-medium">
                        {{ item.name }}
                        <UIcon
                          v-if="!item.sure"
                          name="i-ph-warning"
                          class="text-warning ms-1 size-3.5 align-[-2px]"
                          :aria-label="t('visits.toReview')"
                        />
                      </p>
                      <i18n-t keypath="species.firstTime" scope="global" tag="p" class="text-muted truncate text-sm">
                        <template #day>
                          <NuxtTime :datetime="item.firstSeen" :locale="intlLocale" day="numeric" month="long" />
                        </template>
                        <template #visits>{{ t('summary.visits', { count: item.visits }) }}</template>
                      </i18n-t>
                    </div>
                  </ULink>
                </li>
              </ol>
            </section>
          </div>

          <ul v-else class="grid grid-cols-[repeat(auto-fill,minmax(6rem,1fr))] gap-x-4 gap-y-6">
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
const { compareNames, formatShortDay, intlLocale } = useFormat();
useHead({ title: () => t('nav.species') });

const route = useRoute();
const inDetail = computed(() => route.path.replace(/\/$/, '') !== '/species');
const openId = computed(() => ('id' in route.params ? String(route.params.id) : null));

const site = useSiteQuery();
const {
  data: species,
  error,
  status,
  refresh,
} = useFetch<SeenSpecies[]>('/api/species', {
  key: 'species',
  query: { site },
  server: false,
  default: () => [],
});
useVisitEvents(() => refresh());
const loaded = useKept('species', { data: species, status }, { params: () => [site.value] });

const sort = ref('visits');
const sorts = computed(() => [
  { label: t('species.sorts.visits'), value: 'visits' },
  { label: t('species.sorts.recent'), value: 'recent' },
  { label: t('species.sorts.name'), value: 'name' },
  { label: t('species.sorts.arrivals'), value: 'arrivals' },
]);

// The day the notebook began: the first sighting of all.
const firstSeen = computed(() =>
  species.value.reduce((first, item) => (item.firstSeen < first ? item.firstSeen : first), species.value[0]!.firstSeen),
);
// The year of the first sighting is said once the notebook spans more than one.
const sinceYear = computed(() =>
  new Date(firstSeen.value).getFullYear() === new Date().getFullYear() ? undefined : 'numeric',
);
// Species seen for the first time this year, once the notebook began before it.
const newThisYear = computed(() => {
  if (!sinceYear.value) return null;
  const year = new Date().getFullYear();
  return species.value.filter(item => new Date(item.firstSeen).getFullYear() === year).length;
});

// The life list: species in the order they first came (numbered from the first one), the latest first, by year.
const arrivals = computed(() => {
  const chronological = [...species.value].sort((a, b) => a.firstSeen.localeCompare(b.firstSeen));
  const groups = new Map<number, (SeenSpecies & { rank: number })[]>();
  chronological.forEach((item, index) => {
    const year = new Date(item.firstSeen).getFullYear();
    groups.set(year, [{ ...item, rank: index + 1 }, ...(groups.get(year) ?? [])]);
  });
  return [...groups].reverse().map(([year, items]) => ({ year, items }));
});

// "Today", "yesterday", otherwise a short date.
const lastSeen = (item: SeenSpecies) => {
  const day = describeDay(locale.value, item.lastSeen);
  return day.relative ? day.text : formatShortDay(item.lastSeen);
};

const sorted = computed(() => {
  return [...species.value].sort((a, b) => {
    if (sort.value === 'recent') return b.lastSeen.localeCompare(a.lastSeen);
    if (sort.value === 'name') return compareNames(a.name, b.name);
    return b.visits - a.visits || compareNames(a.name, b.name);
  });
});
</script>
