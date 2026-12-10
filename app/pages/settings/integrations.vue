<template>
  <UDashboardPanel id="settings-integrations">
    <template #header>
      <AppNavbar :title="t('settings.integrations.title')" back="/settings" />
    </template>

    <template #body>
      <div class="w-full max-w-2xl space-y-6">
        <p class="text-muted text-sm">{{ t('settings.integrations.intro') }}</p>
        <UAlert v-if="error" color="error" variant="subtle" :title="t('settings.integrations.loadFailed')" />
        <!-- One card per integration: adding one (iNaturalist…) is a component and a line in `cards`. -->
        <template v-else-if="integrations">
          <component
            :is="card.component"
            v-for="card in cards"
            :key="card.key"
            :status="integrations[card.key]"
            @changed="update"
          />
        </template>
      </div>
    </template>
  </UDashboardPanel>
</template>

<script setup lang="ts">
import { IntegrationNetatmo } from '#components';

definePageMeta({ auth: 'admin' });
const t = useTranslate();
useHead({ title: () => `${t('settings.integrations.title')} · Oizo` });

const { data: integrations, error } = useFetch<Integrations>('/api/integrations', { key: 'integrations' });
const update = (next: Integrations) => (integrations.value = next);

const cards = [{ key: 'netatmo', component: IntegrationNetatmo }] as const;
</script>
