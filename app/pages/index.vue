<template>
  <UDashboardPanel id="today">
    <template #header>
      <AppNavbar :title="t('nav.today')" site />
    </template>

    <template #body>
      <div class="detail:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] grid grid-cols-1 items-start gap-4 sm:gap-6">
        <div class="space-y-4">
          <UAlert
            v-if="unconfigured"
            color="warning"
            variant="subtle"
            icon="i-lucide-plug"
            :title="t('today.unconfigured')"
            :actions="[{ label: t('today.configure'), to: '/welcome', color: 'warning', variant: 'solid' }]"
          />
          <SitePositionBanner />
          <CameraSnapshot />

          <DaySummary v-for="item in summarized" :key="item.id" :site="item" />

          <StatTiles :tiles="counters" />
        </div>

        <section class="space-y-2">
          <h2 class="text-highlighted text-sm font-medium">{{ t('today.latest') }}</h2>
          <UAlert v-if="error" color="error" variant="subtle" :title="t('visits.loadFailed')" />
          <UEmpty v-else-if="!latest.length" icon="i-lucide-bird" :description="t('visits.none')" />
          <ul v-else class="divide-default border-default divide-y overflow-hidden rounded-lg border">
            <li v-for="visit in latest" :key="visit.id">
              <VisitRow :visit="visit" />
            </li>
          </ul>
        </section>
      </div>
    </template>
  </UDashboardPanel>
</template>

<script setup lang="ts">
const t = useTranslate();
useHead({ title: () => `${t('nav.today')} · Oizo` });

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

// In the browser: "today" depends on its time zone.
const midnight = () => new Date(new Date().setHours(0, 0, 0, 0)).toISOString();
const since = ref(midnight());

const site = useSiteQuery();
// One summary per site: the selected one, or each one when all are shown.
const { data: sites } = useSites();
const summarized = computed(() => sites.value.filter(item => !site.value || item.id === site.value));
const { data: today, refresh: refreshToday } = useFetch<Visit[]>('/api/visits', {
  query: { since, site },
  server: false,
});
const {
  data: visits,
  error,
  refresh: refreshLatest,
} = useFetch<Visit[]>('/api/visits', {
  key: 'latest-visits',
  query: { site },
  server: false,
  default: () => [],
});

const latest = computed(() => visits.value.slice(0, 6));

const counters = computed(() => [
  { label: t('nav.visits'), value: today.value?.length },
  {
    label: t('nav.species'),
    value: today.value && new Set(today.value.flatMap(visit => visit.species.flatMap(item => item.id ?? []))).size,
  },
  { label: t('visits.toReview'), value: today.value?.filter(visit => visit.toReview).length, to: '/visits/review' },
]);

useRefresh(() => {
  since.value = midnight();
  refreshToday();
  refreshLatest();
}, 30_000);
</script>
