<template>
  <div class="space-y-3">
    <p class="text-muted text-sm">{{ t('soundModel.description') }}</p>

    <UAlert
      v-if="state && state.cameras !== null && !state.cameras.length"
      color="neutral"
      variant="subtle"
      icon="i-ph-microphone-slash"
      :title="t('soundModel.noCamera')"
      :description="t('soundModel.noCameraHint')"
    />
    <p v-else-if="state?.cameras?.length" class="text-muted text-sm">
      {{ t('soundModel.cameras', { cameras: state.cameras.join(', ') }) }}
    </p>

    <div v-if="state" class="border-default space-y-2 rounded-lg border p-4">
      <p class="text-highlighted text-sm font-medium">{{ t('soundModel.name') }}</p>
      <p class="text-muted text-xs">
        <span class="tabular-nums">{{ formatBytes(state.size) }}</span> · {{ state.name }} · {{ state.version }}
      </p>
      <div class="flex flex-wrap items-center gap-2">
        <UBadge v-if="state.upToDate" :label="t('model.upToDate')" icon="i-ph-check" color="success" variant="subtle" />
        <UBadge v-else-if="state.installed" :label="t('model.newVersion')" color="warning" variant="subtle" />
        <UBadge v-else :label="t('model.notInstalled')" color="neutral" variant="subtle" />
        <UButton
          v-if="!state.upToDate && state.download.status !== 'downloading'"
          :label="state.installed ? t('model.update') : t('soundModel.download')"
          icon="i-ph-download-simple"
          size="xs"
          color="neutral"
          variant="outline"
          @click="start"
        />
        <UButton
          v-if="state.installed && state.download.status !== 'downloading'"
          :label="t('model.uninstall')"
          icon="i-ph-trash"
          size="xs"
          color="error"
          variant="ghost"
          @click="removing = true"
        />
      </div>
      <div v-if="state.download.status === 'downloading'" class="space-y-1">
        <UProgress :model-value="progress" :max="100" />
        <p class="text-muted text-xs tabular-nums">
          {{
            t('model.progress', {
              received: formatBytes(state.download.received),
              total: formatBytes(state.download.total),
            })
          }}
        </p>
      </div>
      <p class="text-dimmed text-xs">{{ t('soundModel.credits') }}</p>
    </div>

    <UAlert
      v-if="state?.download.status === 'failed'"
      color="error"
      variant="subtle"
      :title="t('model.downloadFailed')"
      :description="state.download.error"
    />

    <UModal
      :open="removing"
      :title="t('soundModel.uninstallTitle')"
      :description="t('soundModel.uninstallBody')"
      @update:open="removing = false"
    >
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton :label="t('common.cancel')" color="neutral" variant="outline" @click="removing = false" />
          <UButton :label="t('model.uninstall')" color="error" loading-auto @click="uninstall" />
        </div>
      </template>
    </UModal>
  </div>
</template>

<script setup lang="ts">
// Installing, updating or uninstalling the sound model, which recognizes the birds heard during the visits.
const t = useTranslate();
const { formatBytes } = useFormat();
const toast = useToast();
const { data: state, refresh } = useFetch<SoundModelState>('/api/sound-model', { key: 'sound-model', server: false });

const progress = computed(() => {
  const download = state.value?.download;
  return download?.status === 'downloading' && download.total ? (download.received / download.total) * 100 : 0;
});

// Follows the download while it lasts, here or started from another tab: the server says how far it is.
useEvents(['model'], () => refresh());
watch(
  () => state.value?.download.status,
  (status, before) => {
    if (before === 'downloading' && status === 'idle' && state.value?.upToDate) {
      toast.add({ title: t('soundModel.installed'), color: 'success' });
    }
  },
);

const start = async () => {
  await $fetch('/api/sound-model/download', { method: 'POST' });
  await refresh();
};

const removing = ref(false);
const uninstall = async () => {
  try {
    await $fetch('/api/sound-model', { method: 'DELETE' });
    toast.add({ title: t('soundModel.uninstalled'), color: 'success' });
  } catch (failure) {
    const message = (failure as { data?: { message?: string } }).data?.message;
    toast.add({ title: message ?? t('model.uninstallFailed'), color: 'error' });
  } finally {
    removing.value = false;
    await refresh();
  }
};
</script>
