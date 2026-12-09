<template>
  <div class="space-y-3">
    <p class="text-muted text-sm">{{ t('model.description', { size: sizeLabel }) }}</p>

    <div v-if="state" class="flex flex-wrap items-center gap-3">
      <UBadge
        v-if="state.upToDate"
        :label="t('model.upToDate')"
        icon="i-lucide-check"
        color="success"
        variant="subtle"
      />
      <UBadge v-else-if="state.installed" :label="installedLabel" color="warning" variant="subtle" />
      <UBadge v-else :label="t('model.notInstalled')" color="neutral" variant="subtle" />

      <UButton
        v-if="!state.upToDate && state.download.status !== 'downloading'"
        :label="state.installed ? t('model.update') : t('model.download')"
        icon="i-lucide-download"
        @click="start"
      />
    </div>

    <div v-if="state?.download.status === 'downloading'" class="space-y-1">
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
    <UAlert
      v-else-if="state?.download.status === 'failed'"
      color="error"
      variant="subtle"
      :title="t('model.downloadFailed')"
      :description="state.download.error"
    />

    <UCollapsible v-if="manual" class="space-y-2">
      <UButton
        :label="t('model.importFile')"
        color="neutral"
        variant="link"
        class="px-0"
        trailing-icon="i-lucide-chevron-down"
      />
      <template #content>
        <div class="flex items-center gap-2">
          <UFileUpload
            v-model="file"
            accept=".onnx"
            :label="t('model.chooseModel')"
            layout="list"
            :interactive="false"
            class="grow"
          >
            <template #actions="{ open }">
              <UButton
                :label="t('model.chooseFile')"
                icon="i-lucide-file-up"
                color="neutral"
                variant="outline"
                @click="open()"
              />
            </template>
          </UFileUpload>
          <UButton
            :label="t('model.import')"
            icon="i-lucide-upload"
            :disabled="!file"
            :loading="uploading"
            @click="upload"
          />
        </div>
      </template>
    </UCollapsible>
  </div>
</template>

<script setup lang="ts">
// Installing the identification model: download (and update), or importing a file as a fallback.
defineProps<{ manual?: boolean }>();
const emit = defineEmits<{ installed: [] }>();

const t = useTranslate();
const { formatBytes } = useFormat();
const toast = useToast();
const { data: state, refresh } = useFetch<ModelState>('/api/model', { key: 'model', server: false });

const sizeLabel = computed(() => formatBytes(state.value?.available.size ?? 114_000_000));
const installedLabel = computed(() =>
  t(state.value?.installed === MODEL_IMPORTED ? 'model.imported' : 'model.newVersion'),
);
const progress = computed(() => {
  const download = state.value?.download;
  return download?.status === 'downloading' && download.total ? (download.received / download.total) * 100 : 0;
});

// Tells the page as soon as a model is in place, downloaded, imported or already there.
watch(
  () => state.value?.installed,
  installed => installed && emit('installed'),
  { immediate: true },
);

// Follows the download while it lasts.
const { pause, resume } = useIntervalFn(refresh, 1000, { immediate: false });
watch(
  () => state.value?.download.status,
  (status, before) => {
    if (status === 'downloading') return resume();
    pause();
    if (before === 'downloading' && state.value?.upToDate) {
      toast.add({ title: t('model.installed'), color: 'success' });
    }
  },
);

const start = async () => {
  await $fetch('/api/model/download', { method: 'POST' });
  await refresh();
};

const file = ref<File | null>(null);
const uploading = ref(false);
const upload = async () => {
  if (!file.value) return;
  uploading.value = true;
  try {
    await $fetch('/api/model', {
      method: 'PUT',
      body: file.value,
      headers: { 'content-type': 'application/octet-stream' },
    });
    toast.add({ title: t('model.importedToast'), color: 'success' });
    file.value = null;
    await refresh();
  } catch (failure) {
    const message = (failure as { data?: { message?: string } }).data?.message;
    toast.add({ title: message ?? t('model.importFailed'), color: 'error' });
  } finally {
    uploading.value = false;
  }
};
</script>
