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

        <section class="space-y-2">
          <h2 class="text-highlighted text-sm font-medium">{{ t('settings.identification.sound') }}</h2>
          <SoundModelSetup />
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
            :label="t('settings.identification.automaticGap')"
            name="visitGapMode"
            :description="t('settings.identification.automaticGapHint')"
          >
            <USwitch v-model="automatic" />
          </UFormField>

          <ul v-if="automatic && gaps?.length" class="divide-default divide-y text-sm">
            <li v-for="site in gaps" :key="site.siteId" class="flex items-baseline justify-between gap-4 py-2">
              <span class="text-highlighted">{{ site.name }}</span>
              <span v-if="site.automaticSeconds !== null" class="text-highlighted tabular-nums">
                {{ formatSeconds(site.automaticSeconds) }}
              </span>
              <span v-else class="text-muted">{{ t('settings.identification.notComputed') }}</span>
            </li>
          </ul>

          <UFormField
            :label="automatic ? t('settings.identification.fallbackGap') : t('settings.identification.gap')"
            name="visitGapSeconds"
            :description="
              automatic ? t('settings.identification.fallbackGapHint') : t('settings.identification.gapHint')
            "
          >
            <UInputNumber v-model="state.visitGapSeconds" :min="10" :max="3600" :step="10" :format-options="seconds" />
          </UFormField>

          <p class="text-muted text-sm">
            {{ t('settings.identification.sameSpecies', { factor: SAME_SPECIES_FACTOR }) }}
          </p>
          <p class="text-muted text-sm">{{ t('settings.identification.note') }}</p>

          <UButton
            type="submit"
            :label="t('common.save')"
            :disabled="state.sureSpeciesScore < state.minSpeciesScore"
            loading-auto
          />
        </UForm>

        <section class="space-y-4">
          <div class="space-y-1">
            <h2 class="text-highlighted text-sm font-medium">{{ t('settings.identification.regroupTitle') }}</h2>
            <p class="text-muted text-sm">{{ t('settings.identification.regroupHint') }}</p>
          </div>

          <UButton
            :label="t('settings.identification.compare')"
            color="neutral"
            variant="outline"
            icon="i-lucide-git-compare"
            :disabled="unsaved"
            loading-auto
            @click="compare"
          />
          <p v-if="unsaved" class="text-muted text-sm">{{ t('settings.identification.saveFirst') }}</p>

          <template v-if="preview">
            <div v-for="site in preview" :key="site.siteId" class="space-y-2">
              <h3 class="text-highlighted text-sm font-medium">
                {{ site.name }} · {{ formatSeconds(site.gapSeconds) }}
              </h3>
              <p class="text-sm">
                {{
                  t('settings.identification.regroupSummary', {
                    before: site.visits,
                    after: site.regrouped,
                    unchanged: site.unchanged,
                  })
                }}
                <template v-if="site.locked">
                  {{ t('settings.identification.regroupLocked', { count: site.locked }) }}
                </template>
              </p>
              <ul v-if="site.changes.length" class="divide-default divide-y text-sm">
                <li
                  v-for="change in site.changes"
                  :key="String(change.startedAt)"
                  class="flex flex-wrap items-baseline justify-between gap-x-4 py-1.5"
                >
                  <span class="tabular-nums">
                    <ShortDay :at="change.startedAt" /> · <TimeOfDay :at="change.startedAt" /> →
                    <TimeOfDay :at="change.endedAt" />
                  </span>
                  <span class="text-muted">
                    <template v-for="(visitId, index) in change.before" :key="visitId ?? 'none'">
                      <template v-if="index">, </template>
                      <ULink v-if="visitId !== null" :to="`/visits/${visitId}`" class="text-highlighted">
                        #{{ visitId }}
                      </ULink>
                      <template v-else>{{ t('settings.identification.noVisit') }}</template>
                    </template>
                    → {{ t('settings.identification.visitCount', { count: change.after }) }}
                  </span>
                </li>
              </ul>
            </div>

            <p v-if="!changed" class="text-muted text-sm">{{ t('settings.identification.nothingToRegroup') }}</p>
            <UButton
              v-else
              :label="t('settings.identification.apply')"
              color="warning"
              icon="i-lucide-shuffle"
              loading-auto
              @click="apply"
            />
          </template>
        </section>
      </div>
    </template>
  </UDashboardPanel>
</template>

<script setup lang="ts">
definePageMeta({ auth: 'admin' });
const t = useTranslate();
const toast = useToast();
const { formatPercent, intlLocale } = useFormat();
useHead({ title: () => `${t('settings.identification.title')} · Oizo` });

const { settings, error, save } = useAppSettings();

const state = reactive({
  minSpeciesScore: 0.4,
  sureSpeciesScore: 0.7,
  visitGapMode: 'auto' as VisitGapMode,
  visitGapSeconds: 60,
});
watchEffect(() => {
  if (!settings.value) return;
  const { minSpeciesScore, sureSpeciesScore, visitGapMode, visitGapSeconds } = settings.value;
  Object.assign(state, { minSpeciesScore, sureSpeciesScore, visitGapMode, visitGapSeconds });
});
const automatic = computed({
  get: () => state.visitGapMode === 'auto',
  set: value => (state.visitGapMode = value ? 'auto' : 'manual'),
});

const { data: gaps, refresh: refreshGaps } = useFetch<VisitGap[]>('/api/settings/visit-gaps', {
  key: 'visit-gaps',
  server: false,
});

const seconds = { style: 'unit', unit: 'second', unitDisplay: 'short' } as const;
const formatSeconds = (value: number) => new Intl.NumberFormat(intlLocale.value, seconds).format(value);

const submit = async () => {
  if (!(await save({ ...state }))) return;
  preview.value = null;
  await refreshGaps();
};

// The history is regrouped with the saved rules: the comparison waits until the form is saved.
const unsaved = computed(
  () =>
    !!settings.value && (['visitGapMode', 'visitGapSeconds'] as const).some(key => settings.value![key] !== state[key]),
);
const preview = ref<RegroupSite[] | null>(null);
const changed = computed(() => preview.value?.some(site => site.changes.length) ?? false);

const compare = async () => {
  try {
    preview.value = await $fetch<RegroupSite[]>('/api/settings/regroup');
  } catch {
    toast.add({ title: t('settings.identification.regroupFailed'), color: 'error' });
  }
};

const apply = async () => {
  try {
    await $fetch('/api/settings/regroup', { method: 'POST' });
    toast.add({ title: t('settings.identification.regrouped'), color: 'success' });
    preview.value = await $fetch<RegroupSite[]>('/api/settings/regroup');
  } catch {
    toast.add({ title: t('settings.identification.regroupFailed'), color: 'error' });
  }
};
</script>
