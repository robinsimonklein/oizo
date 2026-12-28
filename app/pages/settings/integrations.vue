<template>
  <UDashboardPanel id="settings-integrations">
    <template #header>
      <AppNavbar :title="t('settings.integrations.title')" back="/settings" />
    </template>

    <template #body>
      <UAlert v-if="error" color="error" variant="subtle" :title="t('settings.integrations.loadFailed')" />
      <div v-else-if="integrations" class="w-full max-w-2xl">
        <ul class="divide-default border-default divide-y overflow-hidden rounded-lg border">
          <SettingRow
            v-for="row in rows"
            :key="row.provider"
            :icon="row.icon"
            :label="INTEGRATION_NAMES[row.provider]"
            :value="t(row.status.connected ? 'integrations.connected' : 'integrations.connect')"
            :hint="row.status.lastError ?? row.account ?? t(`integrations.${row.provider}.description`)"
            :warning="!!row.status.lastError"
            @open="show(row.provider)"
          />
        </ul>

        <IntegrationModal
          v-if="panel"
          :key="panel"
          :open="true"
          :provider="panel"
          :status="integrations[panel]"
          :failure="failure"
          @update:open="value => !value && (panel = undefined)"
          @changed="update"
        />
      </div>
    </template>
  </UDashboardPanel>
</template>

<script setup lang="ts">
// One row per service: connected or not, and what is wrong; the rest is in its panel.
definePageMeta({ auth: 'admin' });
const t = useTranslate();
const toast = useToast();
const route = useRoute();
const router = useRouter();
useHead({ title: () => `${t('settings.integrations.title')} · Oizo` });

const { data: integrations, error } = useFetch<Integrations>('/api/integrations', { key: 'integrations' });
const update = (next: Integrations) => (integrations.value = next);

const rows = computed(() => {
  const { netatmo, inaturalist } = integrations.value!;
  return [
    { provider: 'netatmo' as const, icon: 'i-ph-cloud-sun', status: netatmo, account: null },
    { provider: 'inaturalist' as const, icon: 'i-ph-binoculars', status: inaturalist, account: inaturalist.login },
  ];
});

const panel = ref<IntegrationProvider>();
const failure = ref<string>();
const show = (provider: IntegrationProvider) => {
  failure.value = undefined;
  panel.value = provider;
};

// Back from a service (`callback.get.ts`): the outcome, then a clean address. A failure is said in the service's panel,
// where to try again.
onMounted(() => {
  const provider = INTEGRATION_PROVIDERS.find(name => route.query[name]);
  if (!provider) return;
  if (route.query[provider] === 'connected') toast.add({ title: t(`integrations.${provider}.done`), color: 'success' });
  else {
    show(provider);
    failure.value = typeof route.query.message === 'string' ? route.query.message : t('common.error');
  }
  void router.replace({ query: {} });
});
</script>
