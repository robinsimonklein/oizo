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
          v-else-if="status === 'success' && !species.length"
          variant="naked"
          icon="i-lucide-bird"
          :description="t('species.empty')"
          class="flex-1"
        />

        <template v-else-if="species.length">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <p class="text-muted text-sm">
              {{ t('species.seen', { count: species.length }) }}
            </p>
            <UTabs v-model="sort" :items="sorts" :content="false" size="sm" />
          </div>

          <ul class="grid grid-cols-[repeat(auto-fill,minmax(7rem,1fr))] gap-3">
            <li v-for="item in sorted" :key="item.id">
              <ULink
                :to="`/species/${item.id}`"
                class="border-default hover:bg-muted block space-y-2 rounded-lg border p-2"
                active-class="bg-elevated"
              >
                <VisitThumbnail :detection-id="item.coverId" fill />
                <p class="text-highlighted truncate text-sm font-medium" :title="item.name">{{ item.name }}</p>
                <p class="text-muted flex items-center justify-between text-xs tabular-nums">
                  {{ t('summary.visits', { count: item.visits }) }}
                  <UIcon
                    v-if="!item.sure"
                    name="i-lucide-triangle-alert"
                    class="text-warning"
                    :aria-label="t('visits.toReview')"
                  />
                </p>
              </ULink>
            </li>
          </ul>
        </template>
      </template>
    </UDashboardPanel>

    <NuxtPage />
  </div>
</template>

<script setup lang="ts">
const t = useTranslate();
const { locale } = useI18n();
useHead({ title: () => `${t('nav.species')} · Oizo` });

const route = useRoute();
const inDetail = computed(() => route.path.replace(/\/$/, '') !== '/species');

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
useRefresh(refresh, 60_000);

const sort = ref('visits');
const sorts = computed(() => [
  { label: t('species.sorts.visits'), value: 'visits' },
  { label: t('species.sorts.recent'), value: 'recent' },
  { label: t('species.sorts.name'), value: 'name' },
]);

const sorted = computed(() => {
  const compare = compareNames(locale.value);
  return [...species.value].sort((a, b) => {
    if (sort.value === 'recent') return b.lastSeen.localeCompare(a.lastSeen);
    if (sort.value === 'name') return compare(a.name, b.name);
    return b.visits - a.visits || compare(a.name, b.name);
  });
});
</script>
