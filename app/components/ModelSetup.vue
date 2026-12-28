<template>
  <div class="space-y-3">
    <UTabs
      v-if="state"
      v-model="region"
      :items="regions"
      :content="false"
      :aria-label="t('model.regions')"
      class="w-full"
    />
    <p v-if="state" class="text-muted text-sm">
      {{ t(`model.region.${region}.description`) }}
      <template v-if="state.recommended === region">{{ t('model.recommended') }}</template>
    </p>

    <URadioGroup
      v-if="state"
      :model-value="state.selected"
      :items="items.filter(item => item.region === region)"
      :aria-label="t('settings.identification.model')"
      variant="table"
      value-key="model"
      @update:model-value="choose"
    >
      <template #label="{ item }">
        <span class="flex min-h-7 items-center justify-between gap-3">
          <span class="text-highlighted">{{ t(`model.tier.${item.tier}.name`) }}</span>
          <span class="flex shrink-0 items-center gap-1" @click.stop>
            <span v-if="item.upToDate" class="text-muted text-sm font-normal">{{ t('model.upToDate') }}</span>
            <UButton
              v-else-if="state.download.status !== 'downloading'"
              :label="item.installed ? t('model.update') : formatBytes(item.size)"
              :aria-label="t(item.installed ? 'model.updateNamed' : 'model.downloadNamed', { name: nameOf(item) })"
              icon="i-ph-download-simple"
              size="sm"
              color="neutral"
              variant="outline"
              @click="start(item.model)"
            />
            <UButton
              v-if="item.removable && state.download.status !== 'downloading'"
              icon="i-ph-trash"
              size="sm"
              color="error"
              variant="ghost"
              :aria-label="t('model.uninstallNamed', { name: nameOf(item) })"
              @click="removing = item.model"
            />
          </span>
        </span>
      </template>
      <template #description="{ item }">
        <span class="block">{{ t(`model.tier.${item.tier}.description`) }}</span>
        <span v-if="item.installed && !item.upToDate" class="text-warning block">
          {{ installedLabel(item.installed) }}
        </span>
        <span
          v-if="state.download.status === 'downloading' && state.download.model === item.model"
          class="mt-2 block space-y-1"
        >
          <UProgress :model-value="progress" :max="100" />
          <span class="block text-xs tabular-nums">
            {{
              t('model.progress', {
                received: formatBytes(state.download.received),
                total: formatBytes(state.download.total),
              })
            }}
          </span>
        </span>
      </template>
    </URadioGroup>

    <ConfirmModal
      :open="!!removing"
      :title="t('model.uninstallTitle')"
      :description="t('model.uninstallBody', { name: removingName })"
      :label="t('model.uninstall')"
      :action="uninstall"
      @update:open="removing = undefined"
    />

    <UAlert
      v-if="state?.download.status === 'failed'"
      color="error"
      variant="subtle"
      :title="t('model.downloadFailed')"
      :description="state.download.error"
    />

    <!-- The file takes the place of the chosen model, whichever region is shown. -->
    <div v-if="manual && chosen" class="border-default space-y-3 border-t pt-4">
      <div class="flex items-center justify-between gap-3">
        <div class="min-w-0 text-sm">
          <p class="text-highlighted font-medium">{{ t('model.importFile') }}</p>
          <p class="text-muted">{{ t('model.importHint', { name: nameOf(chosen) }) }}</p>
        </div>
        <UButton
          :label="t('model.chooseFile')"
          :loading="uploading"
          color="neutral"
          variant="outline"
          class="shrink-0"
          @click="input?.click()"
        />
      </div>
      <input ref="input" type="file" accept=".onnx" class="hidden" @change="pick" />
      <div v-if="file" class="flex items-center justify-between gap-3 text-sm">
        <span class="min-w-0 truncate">{{ file.name }}</span>
        <UButton
          :label="t('model.import')"
          icon="i-ph-upload-simple"
          class="shrink-0"
          :loading="uploading"
          @click="upload"
        />
      </div>
    </div>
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

// A model that is not installed cannot be chosen: it is downloaded first, then chosen. The radio group replaces each
// item's `id` with one of its own, for the page: the model goes by `model` there.
const items = computed(() =>
  (state.value?.models ?? []).map(model => ({ ...model, model: model.id, disabled: !model.installed })),
);
const chosen = computed(() => state.value?.models.find(model => model.id === state.value?.selected));
const nameOf = (model: { region: ModelRegion; tier: ModelTier }) =>
  `${t(`model.tier.${model.tier}.name`)} (${t(`model.region.${model.region}.name`)})`;

// One region at a time: the chosen model's; on a new installation, the one recommended for the sites.
const regions = computed(() => MODEL_REGIONS.map(value => ({ label: t(`model.region.${value}.name`), value })));
const picked = ref<ModelRegion>();
const region = computed<ModelRegion>({
  get: () =>
    picked.value ??
    (chosen.value?.installed ? chosen.value.region : (state.value?.recommended ?? chosen.value?.region)) ??
    'europe',
  set: value => (picked.value = value),
});
const installedLabel = (version: string) => t(version === MODEL_IMPORTED ? 'model.imported' : 'model.newVersion');

const progress = computed(() => {
  const download = state.value?.download;
  return download?.status === 'downloading' && download.total ? (download.received / download.total) * 100 : 0;
});

const choose = async (id: ModelId) => {
  if (!state.value || id === state.value.selected) return;
  await save({ identificationModel: id });
  await refresh();
};

// Tells the page as soon as the chosen model is in place, downloaded, imported or already there.
watch(
  () => state.value?.models.find(model => model.id === state.value?.selected)?.installed,
  installed => installed && emit('installed'),
  { immediate: true },
);

// Follows the download while it lasts: the server says how far it is, here or started from another tab.
useEvents(['model'], () => refresh());
let downloading: ModelId | undefined;
watch(
  () => state.value?.download,
  async (download, before) => {
    if (download?.status === 'downloading') {
      downloading = download.model;
      return;
    }
    if (before?.status !== 'downloading' || !state.value) return;
    const model = state.value.models.find(({ id }) => id === downloading);
    if (download?.status === 'idle' && model?.upToDate) {
      // Without an installed chosen model (first installation), the one just downloaded becomes the chosen one.
      if (!state.value.models.some(other => other.installed && other.id === state.value?.selected)) {
        await choose(model.id);
      }
      toast.add({ title: t('model.installed'), color: 'success' });
    }
  },
);

const start = async (id: ModelId) => {
  await $fetch('/api/model/download', { method: 'POST', query: { model: id } });
  await refresh();
};

const removing = ref<ModelId>();
const removingName = computed(() => {
  const model = state.value?.models.find(({ id }) => id === removing.value);
  return model ? nameOf(model) : '';
});
const uninstall = async () => {
  const model = removing.value;
  if (!model) return;
  try {
    await $fetch('/api/model', { method: 'DELETE', query: { model } });
    toast.add({ title: t('model.uninstalled'), color: 'success' });
  } catch (failure) {
    const message = (failure as { data?: { message?: string } }).data?.message;
    toast.add({ title: message ?? t('model.uninstallFailed'), color: 'error' });
  } finally {
    removing.value = undefined;
    await refresh();
  }
};

const input = useTemplateRef<HTMLInputElement>('input');
const file = ref<File | null>(null);
const pick = (event: Event) => {
  const field = event.target as HTMLInputElement;
  file.value = field.files?.[0] ?? null;
  // The same file can be chosen again.
  field.value = '';
};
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
