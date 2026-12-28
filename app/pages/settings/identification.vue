<template>
  <UDashboardPanel id="settings-identification">
    <template #header>
      <AppNavbar :title="t('settings.identification.title')" back="/settings" />
    </template>

    <template #body>
      <UAlert v-if="error" color="error" variant="subtle" :title="t('settings.loadFailed')" />
      <div v-else-if="settings" class="w-full max-w-2xl space-y-6">
        <p v-if="chosen" class="text-highlighted flex items-center gap-2 text-lg font-semibold">
          <UIcon
            :name="chosen.installed ? 'i-ph-check-circle' : 'i-ph-warning-circle'"
            class="size-6 shrink-0"
            :class="chosen.installed ? 'text-success' : 'text-warning'"
          />
          {{ t(chosen.installed ? 'settings.identification.ready' : 'settings.identification.noModel') }}
        </p>
        <USkeleton v-else class="h-7 w-64" />

        <ul class="divide-default border-default divide-y overflow-hidden rounded-lg border">
          <SettingRow
            icon="i-ph-bird"
            :label="t('settings.identification.modelRow')"
            :value="chosen ? t(`model.tier.${chosen.tier}.name`) : ''"
            :hint="modelHint"
            :warning="!!chosen && !chosen.upToDate"
            @open="panel = 'model'"
          />
          <SettingRow
            icon="i-ph-waveform"
            :label="t('settings.identification.sound')"
            :value="soundValue"
            :hint="soundHint"
            @open="panel = 'sound'"
          />
          <SettingRow
            icon="i-ph-timer"
            :label="t('settings.identification.separate')"
            :value="
              t(
                settings.visitGapMode === 'auto'
                  ? 'settings.identification.automatic'
                  : 'settings.identification.manual',
              )
            "
            :hint="gapHint"
            @open="panel = 'gap'"
          />
        </ul>

        <ul class="border-default overflow-hidden rounded-lg border">
          <SettingRow
            icon="i-ph-sliders-horizontal"
            :label="t('settings.identification.advanced')"
            :hint="t('settings.identification.advancedHint')"
            @open="panel = 'advanced'"
          />
        </ul>
      </div>

      <template v-if="settings">
        <ResponsiveModal
          :open="panel === 'model'"
          :title="t('settings.identification.model')"
          @update:open="closePanel"
        >
          <template #body><ModelSetup manual /></template>
        </ResponsiveModal>

        <ResponsiveModal
          :open="panel === 'sound'"
          :title="t('settings.identification.sound')"
          @update:open="closePanel"
        >
          <template #body><SoundModelSetup /></template>
        </ResponsiveModal>

        <VisitGapModal
          v-if="panel === 'gap'"
          :open="true"
          :mode="settings.visitGapMode"
          :gap-seconds="settings.visitGapSeconds"
          :gaps="gaps"
          :save="saveGap"
          @update:open="closePanel"
        />

        <ResponsiveModal
          :open="panel === 'advanced'"
          :title="t('settings.identification.advanced')"
          @update:open="closePanel"
        >
          <template #body>
            <div class="space-y-6">
              <section class="space-y-4">
                <div class="text-sm">
                  <h3 class="text-highlighted font-medium">{{ t('settings.identification.confidence') }}</h3>
                  <p class="text-muted">{{ t('settings.identification.confidenceHint') }}</p>
                </div>
                <ConfidenceSlider
                  :min-species-score="settings.minSpeciesScore"
                  :sure-species-score="settings.sureSpeciesScore"
                  :save="save"
                />
              </section>
              <USeparator />
              <VisitRegroup />
            </div>
          </template>
        </ResponsiveModal>
      </template>
    </template>
  </UDashboardPanel>
</template>

<script setup lang="ts">
// What matters first: whether birds are recognized, with which model, and how visits are told apart. The rest is one
// tap away.
definePageMeta({ auth: 'admin' });
const t = useTranslate();
const { intlLocale } = useFormat();
useHead({ title: () => `${t('settings.identification.title')} · Oizo` });

const { settings, error, save } = useAppSettings();

const panel = ref<'model' | 'sound' | 'gap' | 'advanced'>();
const closePanel = (open: boolean) => {
  if (!open) panel.value = undefined;
};

// The same state as in the panels, which follow the downloads.
const { data: model, refresh: refreshModel } = useFetch<ModelState>('/api/model', { key: 'model', server: false });
const { data: sound, refresh: refreshSound } = useFetch<SoundModelState>('/api/sound-model', {
  key: 'sound-model',
  server: false,
});
useEvents(['model'], () => Promise.all([refreshModel(), refreshSound()]));

const chosen = computed(() => model.value?.models.find(({ id }) => id === model.value?.selected));
const modelHint = computed(() => {
  if (!chosen.value) return undefined;
  if (!chosen.value.installed) return t('model.notInstalled');
  if (chosen.value.upToDate) return t(`model.region.${chosen.value.region}.summary`);
  return t(chosen.value.installed === MODEL_IMPORTED ? 'model.imported' : 'model.newVersion');
});

const soundValue = computed(() => {
  if (!sound.value) return '';
  return t(sound.value.installed ? 'settings.identification.installed' : 'model.notInstalled');
});
const soundHint = computed(() => {
  if (!sound.value) return undefined;
  if (sound.value.installed && !sound.value.upToDate) return t('model.newVersion');
  if (sound.value.cameras && !sound.value.cameras.length) return t('soundModel.noCamera');
  return sound.value.cameras?.join(', ');
});

const { data: gaps, refresh: refreshGaps } = useFetch<VisitGap[]>('/api/settings/visit-gaps', {
  key: 'visit-gaps',
  server: false,
  default: () => [],
});
// One duration when every site has the same one; otherwise the panel tells them apart.
const gapHint = computed(() => {
  const used = new Set(gaps.value.map(site => site.usedSeconds));
  if (!used.size) return undefined;
  if (used.size > 1) return t('settings.identification.gapPerSite');
  const duration = new Intl.NumberFormat(intlLocale.value, { style: 'unit', unit: 'second', unitDisplay: 'short' });
  return t('settings.identification.gapAfter', { duration: duration.format([...used][0]!) });
});
const saveGap = async (update: { visitGapMode: VisitGapMode; visitGapSeconds: number }) => {
  const saved = await save(update);
  if (saved) await refreshGaps();
  return saved;
};
</script>
