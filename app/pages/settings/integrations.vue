<template>
  <UDashboardPanel id="settings-integrations">
    <template #header>
      <AppNavbar :title="t('settings.integrations.title')" back="/settings" />
    </template>

    <template #body>
      <div class="w-full max-w-2xl space-y-6">
        <p class="text-muted text-sm">{{ t('settings.integrations.intro') }}</p>
        <UAlert v-if="error" color="error" variant="subtle" :title="t('settings.integrations.loadFailed')" />
        <!-- One card per integration. -->
        <template v-else-if="integrations">
          <IntegrationNetatmo :status="integrations.netatmo" @changed="update" />
          <IntegrationInaturalist :status="integrations.inaturalist" @changed="update" />
        </template>
      </div>
    </template>
  </UDashboardPanel>
</template>

<script setup lang="ts">
definePageMeta({ auth: 'admin' });
const t = useTranslate();
useHead({ title: () => `${t('settings.integrations.title')} · Oizo` });

const { data: integrations, error } = useFetch<Integrations>('/api/integrations', { key: 'integrations' });
const update = (next: Integrations) => (integrations.value = next);
</script>
