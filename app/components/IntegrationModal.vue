<template>
  <ResponsiveModal v-model:open="open" :title="INTEGRATION_NAMES[provider]">
    <template #description>
      <span class="flex items-center gap-3">
        <img :src="INTEGRATION_LOGOS[provider]" alt="" class="size-8 shrink-0 object-contain" />
        {{ text('description') }}
      </span>
    </template>
    <template #body>
      <div class="space-y-5">
        <UAlert
          v-if="failure || status.lastError"
          color="error"
          variant="subtle"
          icon="i-ph-warning-circle"
          :title="failure ? text('failed') : status.lastError!"
          :description="failure"
        />

        <template v-if="status.connected">
          <div class="text-sm">
            <p class="text-highlighted flex items-center gap-2 font-medium">
              <UIcon name="i-ph-check-circle" class="text-success size-5 shrink-0" />
              {{ login ? text('connectedAs', { login, date }) : text('connectedSince', { date }) }}
            </p>
            <p v-if="provider === 'netatmo'" class="text-muted mt-1">{{ t('integrations.netatmo.stations') }}</p>
          </div>
          <InaturalistGeoprivacy
            v-if="'geoprivacy' in status"
            :model-value="status.geoprivacy"
            @changed="emit('changed', $event)"
          />
          <UButton
            :label="text('setup')"
            :trailing-icon="setupOpen ? 'i-ph-caret-up' : 'i-ph-caret-down'"
            :aria-expanded="setupOpen"
            color="neutral"
            variant="link"
            class="px-0"
            @click="setupOpen = !setupOpen"
          />
        </template>

        <!-- The steps: open until connected, then behind the button above. -->
        <form v-if="setupOpen" :id="form" class="space-y-4" @submit.prevent="connect">
          <p class="text-muted text-sm">
            {{ text('steps') }}
            <template v-if="provider === 'inaturalist'">{{ t('integrations.inaturalist.requirement') }}</template>
          </p>
          <UFormField :label="text('redirectUri')">
            <UInput :model-value="status.redirectUri" readonly class="w-full font-mono" :ui="{ trailing: 'pe-1' }">
              <template #trailing>
                <UButton
                  :icon="copied ? 'i-ph-check' : 'i-ph-copy'"
                  :aria-label="text(copied ? 'copied' : 'copy')"
                  color="neutral"
                  variant="link"
                  size="sm"
                  @click="copy(status.redirectUri)"
                />
              </template>
            </UInput>
          </UFormField>
          <UButton
            :label="text('openDeveloper')"
            trailing-icon="i-ph-arrow-square-out"
            :to="DEVELOPER_PAGES[provider]"
            target="_blank"
            external
            color="neutral"
            variant="outline"
          />
          <div class="grid gap-4 sm:grid-cols-2">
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
        </form>
      </div>
    </template>

    <template #footer="{ sheet }">
      <UButton
        v-if="status.connected"
        :label="text('disconnect')"
        color="error"
        :variant="sheet ? 'soft' : 'ghost'"
        v-bind="sheet ? SHEET_BUTTON : {}"
        loading-auto
        @click="disconnect"
      />
      <UButton
        v-if="setupOpen || status.lastError"
        :label="text(status.connected ? 'reconnect' : 'connect')"
        :type="setupOpen ? 'submit' : 'button'"
        :form="setupOpen ? form : undefined"
        :disabled="!ready"
        :loading="connecting"
        :class="{ 'ms-auto': !sheet }"
        v-bind="sheet ? SHEET_BUTTON : {}"
        @click="!setupOpen && connect()"
      />
    </template>
  </ResponsiveModal>
</template>

<script setup lang="ts">
// A connected service: its account and its settings, or the steps to connect it.
const props = defineProps<{
  provider: IntegrationProvider;
  status: NetatmoStatus | InaturalistStatus;
  /** Why the connection just tried did not work. */
  failure?: string;
}>();
const emit = defineEmits<{ changed: [integrations: Integrations] }>();
const open = defineModel<boolean>('open', { default: false });

const DEVELOPER_PAGES: Record<IntegrationProvider, string> = {
  netatmo: 'https://dev.netatmo.com/apps/createanapp#form',
  inaturalist: 'https://www.inaturalist.org/oauth/applications/new',
};

const t = useTranslate();
const { formatShortDay } = useFormat();
const toast = useToast();
const { copy, copied } = useClipboard();
const form = useId();
const text = (key: string, params: Record<string, string> = {}) => t(`integrations.${props.provider}.${key}`, params);

const login = computed(() => ('login' in props.status ? props.status.login : null));
const date = computed(() => formatShortDay(props.status.connectedAt ?? new Date()));

const setupOpen = ref(!props.status.connected);
watch(
  () => props.status.connected,
  connected => (setupOpen.value = !connected),
);

const clientId = ref(props.status.clientId);
const clientSecret = ref('');
const ready = computed(() => !!clientId.value.trim() && (props.status.clientSecretSet || !!clientSecret.value.trim()));

const fail = (failure: unknown) => toast.add({ title: errorText(failure) ?? t('common.error'), color: 'error' });

// Saves the application's credentials if they changed, then leaves for the service's own page, which sends back here.
const connecting = ref(false);
const connect = async () => {
  if (!ready.value || connecting.value) return;
  connecting.value = true;
  try {
    const id = clientId.value.trim();
    const secret = clientSecret.value.trim();
    if (secret || id !== props.status.clientId)
      await $fetch(`/api/integrations/${props.provider}`, {
        method: 'PUT',
        body: { clientId: id, ...(secret && { clientSecret: secret }) },
      });
    await navigateTo(`/api/integrations/${props.provider}/authorize`, { external: true });
  } catch (failure) {
    connecting.value = false;
    fail(failure);
  }
};

const disconnect = async () => {
  try {
    emit('changed', await $fetch<Integrations>(`/api/integrations/${props.provider}`, { method: 'DELETE' }));
  } catch (failure) {
    fail(failure);
  }
};
</script>
