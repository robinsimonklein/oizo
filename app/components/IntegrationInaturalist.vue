<template>
  <UCard>
    <template #header>
      <div class="flex items-center gap-3">
        <span class="bg-success/10 text-success flex size-8 shrink-0 items-center justify-center rounded-md">
          <UIcon name="i-ph-binoculars" class="size-5" />
        </span>
        <div class="min-w-0 grow">
          <h2 class="text-highlighted font-medium">iNaturalist</h2>
          <p class="text-muted text-sm">{{ t('integrations.inaturalist.description') }}</p>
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
        icon="i-ph-warning-circle"
        :title="status.lastError"
      />

      <div v-if="status.connected" class="flex flex-wrap items-center gap-2">
        <p class="text-muted grow text-sm">
          {{
            status.login
              ? t('integrations.inaturalist.connectedAs', { login: status.login, date: connectedDay })
              : t('integrations.inaturalist.connectedSince', { date: connectedDay })
          }}
        </p>
        <UButton
          :label="t('integrations.inaturalist.setup')"
          icon="i-ph-sliders-horizontal"
          color="neutral"
          variant="ghost"
          size="sm"
          @click="setupOpen = !setupOpen"
        />
        <UButton
          :label="t('integrations.inaturalist.disconnect')"
          color="error"
          variant="ghost"
          size="sm"
          loading-auto
          @click="disconnect"
        />
      </div>

      <!-- How the position of what is sent shows on iNaturalist: blurred unless the administrator says otherwise. -->
      <UFormField
        :label="t('integrations.inaturalist.geoprivacy')"
        :help="t('integrations.inaturalist.geoprivacyHint')"
      >
        <USelect
          :model-value="status.geoprivacy"
          :items="geoprivacyItems"
          class="w-full sm:w-56"
          @update:model-value="saveGeoprivacy($event as Geoprivacy)"
        />
      </UFormField>

      <!-- Setup: open until connected, then behind the Setup button. -->
      <UForm v-if="setupOpen" :state="state" class="space-y-4" @submit="save">
        <div class="flex flex-wrap items-start justify-between gap-2">
          <p class="text-muted min-w-0 grow basis-64 text-sm">
            {{ t('integrations.inaturalist.steps') }} {{ t('integrations.inaturalist.requirement') }}
          </p>
          <UButton
            :label="t('integrations.inaturalist.openDeveloper')"
            trailing-icon="i-ph-arrow-square-out"
            to="https://www.inaturalist.org/oauth/applications/new"
            target="_blank"
            external
            color="neutral"
            variant="outline"
            size="sm"
          />
        </div>
        <UFormField :label="t('integrations.inaturalist.redirectUri')">
          <UInput :model-value="status.redirectUri" readonly class="w-full font-mono" :ui="{ trailing: 'pe-1' }">
            <template #trailing>
              <UButton
                :icon="copied ? 'i-ph-check' : 'i-ph-copy'"
                :aria-label="t(copied ? 'integrations.inaturalist.copied' : 'integrations.inaturalist.copy')"
                color="neutral"
                variant="link"
                size="sm"
                @click="copy(status.redirectUri)"
              />
            </template>
          </UInput>
        </UFormField>
        <div class="grid gap-4 sm:grid-cols-2">
          <UFormField :label="t('integrations.inaturalist.clientId')" name="clientId">
            <UInput v-model="state.clientId" class="w-full" autocomplete="off" />
          </UFormField>
          <UFormField :label="t('integrations.inaturalist.clientSecret')" name="clientSecret">
            <UInput
              v-model="state.clientSecret"
              type="password"
              :placeholder="status.clientSecretSet ? t('integrations.inaturalist.unchanged') : ''"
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
            :label="t(status.connected ? 'integrations.inaturalist.reconnect' : 'integrations.inaturalist.connect')"
            icon="i-ph-sign-in"
            :disabled="!canConnect"
            to="/api/integrations/inaturalist/authorize"
            external
          />
        </div>
      </UForm>
    </div>
  </UCard>
</template>

<script setup lang="ts">
const props = defineProps<{ status: InaturalistStatus }>();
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

const connectedDay = computed(() => formatShortDay(props.status.connectedAt ?? new Date()));

const geoprivacyItems = computed(() =>
  GEOPRIVACIES.map(value => ({
    value,
    label: t(`integrations.inaturalist.geoprivacy${value[0]!.toUpperCase()}${value.slice(1)}`),
  })),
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
      await $fetch<Integrations>('/api/integrations/inaturalist', {
        method: 'PUT',
        body: { clientId: state.clientId.trim(), ...(secret && { clientSecret: secret }) },
      }),
    );
    state.clientSecret = '';
  } catch (failure) {
    fail(failure);
  }
};

const saveGeoprivacy = async (geoprivacy: Geoprivacy) => {
  try {
    emit(
      'changed',
      await $fetch<Integrations>('/api/integrations/inaturalist', { method: 'PUT', body: { geoprivacy } }),
    );
    toast.add({ title: t('integrations.inaturalist.geoprivacySaved'), color: 'success' });
  } catch (failure) {
    fail(failure);
  }
};

const disconnect = async () => {
  try {
    emit('changed', await $fetch<Integrations>('/api/integrations/inaturalist', { method: 'DELETE' }));
  } catch (failure) {
    fail(failure);
  }
};

// Back from iNaturalist (`callback.get.ts`): the outcome, then a clean address.
onMounted(() => {
  const { inaturalist, message } = route.query;
  if (!inaturalist) return;
  if (inaturalist === 'connected') toast.add({ title: t('integrations.inaturalist.done'), color: 'success' });
  else
    toast.add({
      title: t('integrations.inaturalist.failed'),
      description: typeof message === 'string' ? message : undefined,
      color: 'error',
    });
  router.replace({ query: {} });
});
</script>
