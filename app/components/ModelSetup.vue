<template>
  <div class="space-y-3">
    <p class="text-muted text-sm">{{ t('model.description') }}</p>

    <URadioGroup
      v-if="state"
      :model-value="state.selected"
      :items="items"
      variant="card"
      value-key="tier"
      :ui="{ item: 'has-data-[state=checked]:border-primary has-data-[state=checked]:bg-transparent' }"
      @update:model-value="choose"
    >
      <template #description="{ item }">
        <div class="space-y-2">
          <p>{{ t(`model.tier.${item.tier}.description`) }}</p>
          <p class="text-muted text-xs">
            <span class="tabular-nums">{{ formatBytes(item.size) }}</span> · {{ item.name }}
          </p>
          <div class="flex flex-wrap items-center gap-2" @click.stop>
            <UBadge
              v-if="item.upToDate"
              :label="t('model.upToDate')"
              icon="i-lucide-check"
              color="success"
              variant="subtle"
            />
            <UBadge
              v-else-if="item.installed"
              :label="installedLabel(item.installed)"
              color="warning"
              variant="subtle"
            />
            <UBadge v-else :label="t('model.notInstalled')" color="neutral" variant="subtle" />
            <UButton
              v-if="!item.upToDate && state.download.status !== 'downloading'"
              :label="item.installed ? t('model.update') : t('model.download')"
              icon="i-lucide-download"
              size="xs"
              color="neutral"
              variant="outline"
              @click="start(item.tier)"
            />
            <UButton
              v-if="item.removable && state.download.status !== 'downloading'"
              :label="t('model.uninstall')"
              icon="i-lucide-trash-2"
              size="xs"
              color="error"
              variant="ghost"
              @click="removing = item"
            />
          </div>
          <div v-if="state.download.status === 'downloading' && state.download.tier === item.tier" class="space-y-1">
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
        </div>
      </template>
      <template #label="{ item }">{{ t(`model.tier.${item.tier}.name`) }}</template>
    </URadioGroup>

    <UModal
      :open="!!removing"
      :title="t('model.uninstallTitle')"
      :description="t('model.uninstallBody', { name: removing?.name ?? '' })"
      @update:open="removing = undefined"
    >
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton :label="t('common.cancel')" color="neutral" variant="outline" @click="removing = undefined" />
          <UButton :label="t('model.uninstall')" color="error" loading-auto @click="uninstall" />
        </div>
      </template>
    </UModal>

    <UAlert
      v-if="state?.download.status === 'failed'"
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
// Choosing, installing and updating the identification model, or importing a file as a fallback.
defineProps<{ manual?: boolean }>();
const emit = defineEmits<{ installed: [] }>();

const t = useTranslate();
const { formatBytes } = useFormat();
const toast = useToast();
const { data: state, refresh } = useFetch<ModelState>('/api/model', { key: 'model', server: false });
const { save } = useAppSettings();

// A model that is not installed cannot be chosen: it is downloaded first, then chosen.
const items = computed(() => (state.value?.models ?? []).map(model => ({ ...model, disabled: !model.installed })));
const installedLabel = (version: string) => t(version === MODEL_IMPORTED ? 'model.imported' : 'model.newVersion');

const progress = computed(() => {
  const download = state.value?.download;
  return download?.status === 'downloading' && download.total ? (download.received / download.total) * 100 : 0;
});

const choose = async (tier: ModelTier) => {
  if (!state.value || tier === state.value.selected) return;
  await save({ identificationModel: tier });
  await refresh();
};

// Tells the page as soon as the chosen model is in place, downloaded, imported or already there.
watch(
  () => state.value?.models.find(model => model.tier === state.value?.selected)?.installed,
  installed => installed && emit('installed'),
  { immediate: true },
);

// Follows the download while it lasts.
const { pause, resume } = useIntervalFn(refresh, 1000, { immediate: false });
let downloading: ModelTier | undefined;
watch(
  () => state.value?.download,
  async (download, before) => {
    if (download?.status === 'downloading') {
      downloading = download.tier;
      return resume();
    }
    pause();
    if (before?.status !== 'downloading' || !state.value) return;
    const model = state.value.models.find(({ tier }) => tier === downloading);
    if (download?.status === 'idle' && model?.upToDate) {
      // Without an installed chosen model (first installation), the one just downloaded becomes the chosen one.
      if (!state.value.models.some(other => other.installed && other.tier === state.value?.selected)) {
        await choose(model.tier);
      }
      toast.add({ title: t('model.installed'), color: 'success' });
    }
  },
);

const start = async (tier: ModelTier) => {
  await $fetch('/api/model/download', { method: 'POST', query: { tier } });
  await refresh();
};

const removing = ref<ModelOption>();
const uninstall = async () => {
  const model = removing.value;
  if (!model) return;
  try {
    await $fetch('/api/model', { method: 'DELETE', query: { tier: model.tier } });
    toast.add({ title: t('model.uninstalled'), color: 'success' });
  } catch (failure) {
    const message = (failure as { data?: { message?: string } }).data?.message;
    toast.add({ title: message ?? t('model.uninstallFailed'), color: 'error' });
  } finally {
    removing.value = undefined;
    await refresh();
  }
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
