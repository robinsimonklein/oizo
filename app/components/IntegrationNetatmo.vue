<template>
  <UCard>
    <template #header>
      <div class="flex items-center gap-3">
        <img src="/integrations/netatmo.svg" alt="" class="size-8 shrink-0" />
        <div class="min-w-0 grow">
          <h2 class="text-highlighted font-medium">Netatmo</h2>
          <p class="text-muted text-sm">{{ t('integrations.netatmo.description') }}</p>
        </div>
        <UBadge
          :label="t(status.connected ? 'integrations.connected' : 'integrations.notConnected')"
          :color="status.lastError ? 'error' : status.connected ? 'success' : 'neutral'"
          variant="subtle"
          size="sm"
        />
      </div>
    </template>

    <div class="space-y-4">
      <UAlert
        v-if="status.lastError"
        color="error"
        variant="subtle"
        icon="i-lucide-circle-alert"
        :title="status.lastError"
      />

      <div v-if="status.connected" class="flex flex-wrap items-center gap-2">
        <p class="text-muted grow text-sm">
          {{ t('integrations.netatmo.connectedSince', { date: formatShortDay(status.connectedAt ?? new Date()) }) }}
        </p>
        <UButton
          :label="t('integrations.netatmo.setup')"
          icon="i-lucide-settings-2"
          color="neutral"
          variant="ghost"
          size="sm"
          @click="setupOpen = !setupOpen"
        />
        <UButton
          :label="t('integrations.netatmo.disconnect')"
          color="error"
          variant="ghost"
          size="sm"
          loading-auto
          @click="disconnect"
        />
      </div>

      <!-- Setup: open until connected, then behind the Setup button. -->
      <UForm v-if="setupOpen" :state="state" class="space-y-4" @submit="save">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <p class="text-muted text-sm">{{ t('integrations.netatmo.steps') }}</p>
          <UButton
            :label="t('integrations.netatmo.openDeveloper')"
            trailing-icon="i-lucide-external-link"
            to="https://dev.netatmo.com/apps/createanapp#form"
            target="_blank"
            external
            color="neutral"
            variant="outline"
            size="sm"
          />
        </div>
        <UFormField :label="t('integrations.netatmo.redirectUri')">
          <UInput :model-value="status.redirectUri" readonly class="w-full font-mono" :ui="{ trailing: 'pe-1' }">
            <template #trailing>
              <UButton
                :icon="copied ? 'i-lucide-check' : 'i-lucide-copy'"
                :aria-label="t(copied ? 'integrations.netatmo.copied' : 'integrations.netatmo.copy')"
                color="neutral"
                variant="link"
                size="sm"
                @click="copy(status.redirectUri)"
              />
            </template>
          </UInput>
        </UFormField>
        <div class="grid gap-4 sm:grid-cols-2">
          <UFormField :label="t('integrations.netatmo.clientId')" name="clientId">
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
        <div class="flex flex-wrap justify-end gap-2">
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
        </div>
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

const setupOpen = ref(!props.status.connected);
watch(
  () => props.status.connected,
  connected => (setupOpen.value = !connected),
);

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
