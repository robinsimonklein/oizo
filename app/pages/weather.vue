<template>
  <UDashboardPanel id="weather" class="detail:hidden">
    <template #header>
      <AppNavbar :title="t('weather.title')" back="/" back-until="always" />
    </template>

    <template #body>
      <UEmpty v-if="sitesLoaded && !placed" icon="i-ph-map-pin" :description="t('weather.unplaced')" />
      <SiteWeather v-else-if="placed && loaded && !wide" :site="placed" :weather="weather ?? null" />
    </template>
  </UDashboardPanel>
</template>

<script setup lang="ts">
// Where the home page has no room for it: on a wide screen, it shows all of it itself, and this page leads there
// (hidden until then).
const t = useTranslate();
useHead({ title: () => t('weather.title') });

const { status: sitesStatus } = useSites();
const sitesLoaded = useLoaded(sitesStatus);
const { placed, weather, loaded } = useSiteWeather();

const wide = useDetailScreen();
if (import.meta.client) watch(wide, value => value && navigateTo('/', { replace: true }), { immediate: true });
</script>
