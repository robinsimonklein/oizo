<template>
  <UDashboardPanel id="settings-integration">
    <template #header>
      <AppNavbar :title="INTEGRATION_NAMES[provider]" back="/settings/integrations" back-until="always" />
    </template>

    <template #body>
      <UAlert v-if="error" color="error" variant="subtle" :title="t('settings.integrations.loadFailed')" />
      <div v-else-if="integrations && status" class="w-full max-w-2xl space-y-6">
        <header class="flex items-center gap-4 max-md:flex-col max-md:text-center">
          <IntegrationLogo :provider="provider" large />
          <div class="space-y-1">
            <!-- The name is already the title of the page. -->
            <p class="text-muted max-w-md">{{ text('description') }}</p>
            <p v-if="status.connected" class="text-highlighted text-sm text-balance">
              <UIcon name="i-ph-check-circle" class="text-success me-0.5 size-5 align-[-0.3rem]" />
              {{ login ? text('connectedAs', { login, date }) : text('connectedSince', { date }) }}
            </p>
          </div>
        </header>

        <UAlert
          v-if="failure || status.lastError"
          color="error"
          variant="subtle"
          icon="i-ph-warning-circle"
          :title="failure ? text('failed') : status.lastError!"
          :description="failure"
          :actions="
            status.connected ? [{ label: text('reconnect'), color: 'error', variant: 'outline', onClick: again }] : []
          "
        />

        <template v-if="status.connected">
          <IntegrationStations v-if="provider === 'netatmo'" :stations="integrations.netatmo.stations" />
          <template v-else>
            <IntegrationObservations :observations="integrations.inaturalist.observations" />
            <InaturalistGeoprivacy :model-value="integrations.inaturalist.geoprivacy" @changed="update" />
            <InaturalistProjects
              :model-value="integrations.inaturalist.projects"
              :label="t('integrations.inaturalist.projects')"
              empty-link
              @update:model-value="saveProjects"
            />
          </template>

          <ul class="card-list overflow-hidden">
            <SettingRow
              icon="i-ph-sliders-horizontal"
              :label="t('integrations.application', { service: INTEGRATION_NAMES[provider] })"
              :hint="t('integrations.applicationHint')"
              @open="setupOpen = true"
            />
          </ul>
          <UButton
            :label="text('disconnect')"
            color="error"
            variant="soft"
            loading-auto
            class="max-md:min-h-12 max-md:w-full max-md:justify-center"
            @click="disconnect"
          />

          <ResponsiveModal
            v-model:open="setupOpen"
            :title="t('integrations.application', { service: INTEGRATION_NAMES[provider] })"
          >
            <template #body><IntegrationSteps :provider="provider" :status="status" /></template>
          </ResponsiveModal>
        </template>
        <IntegrationSteps v-else :provider="provider" :status="status" />
      </div>
    </template>
  </UDashboardPanel>
</template>

<script setup lang="ts">
// The page of a service: the steps to connect it, then what it gives and its settings.
definePageMeta({
  auth: 'admin',
  validate: route => INTEGRATION_PROVIDERS.some(name => route.path.replace(/\/$/, '').endsWith(`/${name}`)),
});
const t = useTranslate();
const { formatShortDay } = useFormat();
const toast = useToast();
const route = useRoute();
const router = useRouter();

const provider = route.params.provider as IntegrationProvider;
const text = (key: string, params: Record<string, string> = {}) => t(`integrations.${provider}.${key}`, params);
useHead({ title: INTEGRATION_NAMES[provider] });

const { data: integrations, error } = useIntegrations();
const update = (next: Integrations) => (integrations.value = next);
const status = computed(() => integrations.value?.[provider]);
const login = computed(() => (provider === 'inaturalist' ? integrations.value?.inaturalist.login : null));
const date = computed(() => formatShortDay(status.value?.connectedAt ?? new Date()));

const setupOpen = ref(false);
// The credentials are known: straight to the service's page.
const again = () => navigateTo(`/api/integrations/${provider}/authorize`, { external: true });

// Back from the service (`callback.get.ts`): the outcome, then a clean address.
const failure = ref<string>();
onMounted(() => {
  const { outcome, message } = route.query;
  if (!outcome) return;
  if (outcome === 'connected') toast.add({ title: text('done'), color: 'success' });
  else failure.value = typeof message === 'string' ? message : t('common.error');
  void router.replace({ query: {} });
});

// Shown at once: a second project chosen before the answer adds to the first.
const saveProjects = async (projects: InaturalistProject[]) => {
  const current = integrations.value;
  if (!current) return;
  update({ ...current, inaturalist: { ...current.inaturalist, projects } });
  try {
    await $fetch('/api/integrations/inaturalist', { method: 'PUT', body: { projects } });
    toast.add({ title: t('integrations.inaturalist.projectsSaved'), color: 'success' });
  } catch (refusal) {
    update(current);
    toast.add({ title: errorText(refusal) ?? t('common.error'), color: 'error' });
  }
};

const disconnect = async () => {
  try {
    update(await $fetch<Integrations>(`/api/integrations/${provider}`, { method: 'DELETE' }));
    failure.value = undefined;
  } catch (refusal) {
    toast.add({ title: errorText(refusal) ?? t('common.error'), color: 'error' });
  }
};
</script>
