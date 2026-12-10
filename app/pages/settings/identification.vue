<template>
  <UDashboardPanel id="settings-identification">
    <template #header>
      <AppNavbar :title="t('settings.identification.title')" back="/settings" />
    </template>

    <template #body>
      <UAlert v-if="error" color="error" variant="subtle" :title="t('settings.loadFailed')" />
      <div v-else-if="settings" class="w-full max-w-2xl space-y-8">
        <section class="space-y-2">
          <h2 class="text-highlighted text-sm font-medium">{{ t('settings.identification.model') }}</h2>
          <ModelSetup manual />
        </section>

        <UForm :state="state" class="space-y-6" @submit="submit">
          <UFormField
            :label="t('settings.identification.minScore', { value: formatPercent(state.minSpeciesScore) })"
            name="minSpeciesScore"
            :description="t('settings.identification.minScoreHint')"
          >
            <USlider v-model="state.minSpeciesScore" :min="0.05" :max="0.95" :step="0.05" class="mt-2" />
          </UFormField>

          <UFormField
            :label="t('settings.identification.sureScore', { value: formatPercent(state.sureSpeciesScore) })"
            name="sureSpeciesScore"
            :description="t('settings.identification.sureScoreHint')"
            :error="state.sureSpeciesScore < state.minSpeciesScore ? t('validation.aboveMinimum') : undefined"
          >
            <USlider v-model="state.sureSpeciesScore" :min="0.05" :max="1" :step="0.05" class="mt-2" />
          </UFormField>

          <UFormField
            :label="t('settings.identification.gap')"
            name="visitGapSeconds"
            :description="t('settings.identification.gapHint')"
          >
            <UInputNumber v-model="state.visitGapSeconds" :min="10" :max="3600" :step="10" :format-options="seconds" />
          </UFormField>

          <p class="text-muted text-sm">{{ t('settings.identification.note') }}</p>

          <UButton
            type="submit"
            :label="t('common.save')"
            :disabled="state.sureSpeciesScore < state.minSpeciesScore"
            loading-auto
          />
        </UForm>

        <section class="border-default space-y-3 border-t pt-6">
          <div>
            <h2 class="text-highlighted text-sm font-medium">{{ t('settings.identification.reidentify') }}</h2>
            <p class="text-muted text-sm">{{ t('settings.identification.reidentifyHint') }}</p>
          </div>
          <UFormField :label="t('settings.identification.reidentifyDays')" name="reidentifyDays">
            <UInputNumber v-model="days" :min="1" :max="30" :format-options="dayUnit" />
          </UFormField>
          <p class="text-muted text-sm">
            {{
              reidentify?.running
                ? t('settings.identification.reidentifyRunning')
                : t('settings.identification.reidentifyCount', { count: reidentify?.count ?? 0 })
            }}
          </p>
          <UButton
            :label="t('settings.identification.reidentifyButton')"
            icon="i-lucide-refresh-cw"
            color="neutral"
            variant="subtle"
            :disabled="!reidentify?.count || reidentify.running"
            loading-auto
            @click="startReidentify"
          />
        </section>
      </div>
    </template>
  </UDashboardPanel>
</template>

<script setup lang="ts">
definePageMeta({ auth: 'admin' });
const t = useTranslate();
const { formatPercent } = useFormat();
useHead({ title: () => `${t('settings.identification.title')} · Oizo` });

const { settings, error, save } = useAppSettings();

const state = reactive({ minSpeciesScore: 0.4, sureSpeciesScore: 0.7, visitGapSeconds: 60 });
watchEffect(() => {
  if (!settings.value) return;
  const { minSpeciesScore, sureSpeciesScore, visitGapSeconds } = settings.value;
  Object.assign(state, { minSpeciesScore, sureSpeciesScore, visitGapSeconds });
});

const seconds = { style: 'unit', unit: 'second', unitDisplay: 'short' } as const;

const submit = () => save({ ...state });

// Detections identified before each bird was cropped on its own box.
const days = ref(7);
const dayUnit = { style: 'unit', unit: 'day', unitDisplay: 'long' } as const;
const { data: reidentify, refresh: refreshReidentify } = useFetch('/api/identification/reidentify', {
  query: { days },
  server: false,
});
// While it runs, the state follows.
useRefresh(() => reidentify.value?.running && refreshReidentify(), 5000);

const toast = useToast();
const startReidentify = async () => {
  try {
    await $fetch('/api/identification/reidentify', { method: 'POST', body: { days: days.value } });
    toast.add({ title: t('settings.identification.reidentifyStarted'), color: 'success' });
  } catch (failure) {
    const data = (failure as { data?: { message?: string } }).data;
    toast.add({ title: data?.message ?? t('common.error'), color: 'error' });
  }
  await refreshReidentify();
};
</script>
