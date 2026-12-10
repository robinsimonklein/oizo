<template>
  <UCard>
    <template #header>
      <div class="flex items-center gap-3">
        <UIcon name="i-lucide-thermometer-sun" class="text-muted size-5" />
        <h2 class="text-highlighted grow font-medium">Netatmo</h2>
        <UBadge
          :label="t(status.connected ? 'integrations.connected' : 'integrations.notConnected')"
          :color="status.connected ? 'success' : 'neutral'"
          variant="subtle"
        />
      </div>
    </template>

    <div class="space-y-4">
      <p class="text-muted text-sm">{{ t('integrations.netatmo.description') }}</p>

      <UAlert
        v-if="status.lastError"
        color="error"
        variant="subtle"
        icon="i-lucide-circle-alert"
        :title="status.lastError"
      />

      <template v-if="status.connected">
        <p class="text-muted text-sm">
          <template v-if="status.connectedAt">
            {{ t('integrations.netatmo.connectedSince', { date: formatShortDay(status.connectedAt) }) }}
          </template>
          {{ t('integrations.netatmo.linkStations') }}
        </p>
      </template>
      <p v-else class="text-muted text-sm">
        {{ t('integrations.netatmo.steps') }}
        <ULink
          to="https://dev.netatmo.com/apps"
          target="_blank"
          external
          class="text-primary inline-flex items-center gap-1"
        >
          {{ t('integrations.netatmo.openDeveloper') }}
          <UIcon name="i-lucide-external-link" class="size-3.5" />
        </ULink>
      </p>

      <UFormField
        :label="t('integrations.netatmo.redirectUri')"
        :description="t('integrations.netatmo.redirectUriHint')"
      >
        <div class="flex gap-2">
          <UInput :model-value="status.redirectUri" readonly class="grow font-mono" />
          <UButton
            :label="copied ? t('integrations.netatmo.copied') : t('integrations.netatmo.copy')"
            :icon="copied ? 'i-lucide-check' : 'i-lucide-copy'"
            color="neutral"
            variant="outline"
            @click="copy(status.redirectUri)"
          />
        </div>
      </UFormField>

      <UForm :state="state" class="space-y-4" @submit="save">
        <div class="grid gap-4 sm:grid-cols-2">
          <UFormField :label="t('integrations.netatmo.clientId')" name="clientId" required>
            <UInput v-model="state.clientId" class="w-full" autocomplete="off" />
          </UFormField>
          <UFormField :label="t('integrations.netatmo.clientSecret')" name="clientSecret">
            <UInput
              v-model="state.clientSecret"
              type="password"
              :placeholder="status.clientSecretSet ? t('integrations.netatmo.unchanged') : ''"
              class="w-full"
              autocomplete="new-password"
            />
          </UFormField>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <UButton
            type="submit"
            :label="t('common.save')"
            color="neutral"
            variant="outline"
            :disabled="!state.clientId.trim() || (!status.clientSecretSet && !state.clientSecret.trim())"
            loading-auto
          />
          <UButton
            :label="t(status.connected ? 'integrations.netatmo.reconnect' : 'integrations.netatmo.connect')"
            icon="i-lucide-log-in"
            :disabled="!canConnect"
            to="/api/integrations/netatmo/authorize"
            external
          />
          <UButton
            v-if="status.connected"
            :label="t('integrations.netatmo.disconnect')"
            color="error"
            variant="ghost"
            loading-auto
            @click="disconnect"
          />
        </div>
        <p v-if="!canConnect" class="text-muted text-xs">{{ t('integrations.netatmo.saveFirst') }}</p>
      </UForm>
    </div>
  </UCard>
</template>

<script setup lang="ts">
const props = defineProps<{ status: NetatmoStatus }>();
const emit = defineEmits<{ changed: [integrations: Integrations] }>();

const t = useTranslate();
const { formatShortDay } = useFormat();
const toast = useToast();
const route = useRoute();
const router = useRouter();
const { copy, copied } = useClipboard();

const state = reactive({ clientId: props.status.clientId, clientSecret: '' });
// Saved credentials, unchanged since: the authorization uses those.
const canConnect = computed(
  () => !!props.status.clientId && props.status.clientSecretSet && state.clientId.trim() === props.status.clientId,
);

const fail = (failure: unknown) => {
  const data = (failure as { data?: { message?: string } }).data;
  toast.add({ title: data?.message ?? t('common.error'), color: 'error' });
};

const save = async () => {
  try {
    const secret = state.clientSecret.trim();
    emit(
      'changed',
      await $fetch<Integrations>('/api/integrations/netatmo', {
        method: 'PUT',
        body: { clientId: state.clientId.trim(), ...(secret && { clientSecret: secret }) },
      }),
    );
    state.clientSecret = '';
  } catch (failure) {
    fail(failure);
  }
};

const disconnect = async () => {
  try {
    emit('changed', await $fetch<Integrations>('/api/integrations/netatmo', { method: 'DELETE' }));
  } catch (failure) {
    fail(failure);
  }
};

// Back from Netatmo (`callback.get.ts`): the outcome, then a clean address.
onMounted(() => {
  const { netatmo, message } = route.query;
  if (!netatmo) return;
  if (netatmo === 'connected') toast.add({ title: t('integrations.netatmo.done'), color: 'success' });
  else
    toast.add({
      title: t('integrations.netatmo.failed'),
      description: typeof message === 'string' ? message : undefined,
      color: 'error',
    });
  router.replace({ query: {} });
});
</script>
