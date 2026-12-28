<template>
  <UDashboardPanel id="settings-integrations">
    <template #header>
      <AppNavbar :title="t('settings.integrations.title')" back="/settings" />
    </template>

    <template #body>
      <UAlert v-if="error" color="error" variant="subtle" :title="t('settings.integrations.loadFailed')" />
      <div v-else class="w-full max-w-2xl space-y-6">
        <section v-for="group in groups" :key="group.label" class="space-y-2">
          <h2 class="text-muted text-sm font-medium">{{ group.label }}</h2>
          <ul class="divide-default border-default divide-y overflow-hidden rounded-lg border">
            <li v-for="{ provider, hint, warning } in group.services" :key="provider">
              <ULink
                :to="`/settings/integrations/${provider}`"
                class="hover:bg-elevated active:bg-elevated outline-primary/25 flex min-h-18 items-center gap-3.5 px-3.5 py-3 -outline-offset-3 focus-visible:outline-3"
              >
                <IntegrationLogo :provider="provider" />
                <span class="min-w-0 grow">
                  <span class="text-highlighted block font-medium">{{ INTEGRATION_NAMES[provider] }}</span>
                  <span class="block text-[0.8125rem]" :class="warning ? 'text-warning' : 'text-muted'">
                    {{ hint }}
                  </span>
                </span>
                <UIcon name="i-ph-caret-right" class="text-dimmed size-4 shrink-0" />
              </ULink>
            </li>
          </ul>
        </section>
      </div>
    </template>
  </UDashboardPanel>
</template>

<script setup lang="ts">
// The services, those connected first: what each one gives now, or what is wrong. The rest is on its own page.
definePageMeta({ auth: 'admin' });
const t = useTranslate();
const { formatTemperature } = useFormat();
useHead({ title: () => `${t('settings.integrations.title')} · Oizo` });

const { data: integrations, error } = useIntegrations();

/** What a connected service has to say, in a few words. */
const news = (provider: IntegrationProvider) => {
  const { netatmo, inaturalist } = integrations.value!;
  if (provider === 'inaturalist') return inaturalist.login;
  const station = netatmo.stations.find(item => typeof item.reading?.temperature === 'number');
  return station && `${station.siteName} · ${formatTemperature(station.reading!.temperature!)}`;
};

const groups = computed(() => {
  const all = integrations.value;
  if (!all) return [];
  const services = INTEGRATION_PROVIDERS.map(provider => {
    const { connected } = all[provider];
    const problem = integrationProblem(all, provider);
    return {
      provider,
      connected,
      warning: !!problem,
      hint: problem ?? ((connected && news(provider)) || t(`integrations.${provider}.description`)),
    };
  });
  return [
    { label: t('integrations.connectedServices'), services: services.filter(item => item.connected) },
    { label: t('integrations.discover'), services: services.filter(item => !item.connected) },
  ].filter(group => group.services.length);
});
</script>
