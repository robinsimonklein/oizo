<template>
  <form class="space-y-6" @submit.prevent="connect">
    <ol class="space-y-6">
      <li v-for="(step, index) in steps" :key="step.key" class="flex gap-3.5">
        <span
          class="flex size-7 shrink-0 items-center justify-center rounded-full text-sm font-semibold"
          :class="step.done ? 'bg-primary text-inverted' : 'bg-inverted text-inverted'"
        >
          <UIcon v-if="step.done" name="i-ph-check" class="size-4" />
          <template v-else>{{ index + 1 }}</template>
        </span>
        <div class="min-w-0 grow space-y-3 pt-0.5">
          <h3 class="text-highlighted font-medium">{{ step.title }}</h3>
          <template v-if="step.key === 'redirect'">
            <UInput
              :model-value="status.redirectUri"
              readonly
              :aria-label="text('redirectUri')"
              class="w-full font-mono"
              :ui="{ trailing: 'pe-1' }"
            >
              <template #trailing>
                <UButton
                  :icon="copied ? 'i-ph-check' : 'i-ph-copy'"
                  :aria-label="text(copied ? 'copied' : 'copy')"
                  color="neutral"
                  variant="link"
                  size="sm"
                  @click="copyUri"
                />
              </template>
            </UInput>
          </template>
          <template v-else-if="step.key === 'create'">
            <p class="text-muted text-sm">
              {{ t('integrations.steps.createHint') }}
              <template v-if="provider === 'inaturalist'">{{ t('integrations.inaturalist.requirement') }}</template>
            </p>
            <UButton
              :label="text('openDeveloper')"
              trailing-icon="i-ph-arrow-square-out"
              :to="DEVELOPER_PAGES[provider]"
              target="_blank"
              external
              color="neutral"
              variant="outline"
            />
          </template>
          <div v-else class="grid gap-4 sm:grid-cols-2">
            <UFormField :label="text('clientId')">
              <UInput v-model="clientId" class="w-full" autocomplete="off" />
            </UFormField>
            <UFormField :label="text('clientSecret')">
              <UInput
                v-model="clientSecret"
                type="password"
                :placeholder="status.clientSecretSet ? text('unchanged') : ''"
                class="w-full"
                autocomplete="new-password"
              />
            </UFormField>
          </div>
        </div>
      </li>
    </ol>
    <UButton
      type="submit"
      :label="text(status.connected ? 'reconnect' : 'connect')"
      :disabled="!ready"
      :loading="connecting"
      size="xl"
      class="max-md:min-h-12 max-md:w-full max-md:justify-center"
    />
  </form>
</template>

<script setup lang="ts">
// Connecting a service: each installation uses its own application, created on the service's site.
const props = defineProps<{ provider: IntegrationProvider; status: NetatmoStatus | InaturalistStatus }>();

const DEVELOPER_PAGES: Record<IntegrationProvider, string> = {
  netatmo: 'https://dev.netatmo.com/apps/createanapp#form',
  inaturalist: 'https://www.inaturalist.org/oauth/applications/new',
};

const t = useTranslate();
const { copy, copied } = useClipboard();
const text = (key: string) => t(`integrations.${props.provider}.${key}`);

const uriCopied = ref(false);
const copyUri = async () => {
  await copy(props.status.redirectUri);
  uriCopied.value = true;
};

const { clientId, clientSecret, ready, connecting, connect } = useIntegrationConnect(
  () => props.provider,
  () => props.status,
);

const steps = computed(() => [
  { key: 'redirect', title: t('integrations.steps.redirect'), done: uriCopied.value },
  {
    key: 'create',
    title: t('integrations.steps.create', { service: INTEGRATION_NAMES[props.provider] }),
    done: ready.value,
  },
  { key: 'credentials', title: t('integrations.steps.credentials'), done: ready.value },
]);
</script>
