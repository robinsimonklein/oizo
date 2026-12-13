<template>
  <UDashboardPanel id="settings-storage">
    <template #header>
      <AppNavbar :title="t('settings.storage.title')" back="/settings" />
    </template>

    <template #body>
      <div class="w-full max-w-2xl space-y-6">
        <KeyFigures v-if="status" :figures="figures" />

        <UAlert v-if="error" color="error" variant="subtle" :title="t('settings.loadFailed')" />
        <UForm v-else-if="settings" :state="state" class="space-y-6" @submit="submit">
          <UFormField
            :label="t('settings.storage.keepVisits')"
            name="retentionDays"
            :description="t('settings.storage.keepVisitsHint')"
          >
            <UInputNumber v-model="state.retentionDays" :min="0" :max="36500" :format-options="days" />
          </UFormField>
          <p class="text-muted text-sm">{{ t('settings.storage.imagesNote') }}</p>
          <UFormField
            :label="t('settings.storage.saveClips')"
            name="saveClips"
            :description="t('settings.storage.saveClipsHint')"
          >
            <USwitch v-model="state.saveClips" />
          </UFormField>
          <UFormField
            v-if="state.saveClips"
            :label="t('settings.storage.keepClips')"
            name="clipRetentionDays"
            :description="t('settings.storage.keepClipsHint')"
          >
            <UInputNumber v-model="state.clipRetentionDays" :min="0" :max="36500" :format-options="days" />
          </UFormField>
          <UButton type="submit" :label="t('common.save')" loading-auto />
        </UForm>
      </div>
    </template>
  </UDashboardPanel>
</template>

<script setup lang="ts">
definePageMeta({ auth: 'admin' });
const t = useTranslate();
const { formatBytes } = useFormat();
useHead({ title: () => `${t('settings.storage.title')} · Oizo` });

const { settings, error, save } = useAppSettings();
const { data: status } = useFetch<AppStatus>('/api/status', { key: 'status', server: false });

const state = reactive({ retentionDays: 0, saveClips: true, clipRetentionDays: 30 });
watchEffect(() => {
  if (!settings.value) return;
  state.retentionDays = settings.value.retentionDays;
  state.saveClips = settings.value.saveClips;
  state.clipRetentionDays = settings.value.clipRetentionDays;
});

const days = { style: 'unit', unit: 'day', unitDisplay: 'long' } as const;

const figures = computed(() => {
  const { database, media } = status.value!;
  return [
    { label: t('nav.visits'), value: database.visits },
    { label: t('settings.storage.detections'), value: database.detections },
    { label: t('settings.storage.database'), value: formatBytes(database.size) },
    { label: t('settings.storage.media'), value: formatBytes(media.size) },
  ];
});

const submit = () =>
  save({ retentionDays: state.retentionDays, saveClips: state.saveClips, clipRetentionDays: state.clipRetentionDays });
</script>
