<template>
  <ResponsiveModal v-model:open="open" :title="t('settings.identification.separate')">
    <template #body>
      <form :id="form" class="space-y-5" @submit.prevent="submit">
        <div class="flex items-center justify-between gap-4 text-sm">
          <label :for="switchId">
            <span class="text-highlighted block font-medium">{{ t('settings.identification.automaticGap') }}</span>
            <span class="text-muted block">{{ t('settings.identification.automaticGapHint') }}</span>
          </label>
          <USwitch :id="switchId" v-model="automatic" />
        </div>

        <ul v-if="automatic" class="divide-default border-default divide-y rounded-lg border text-sm">
          <li v-for="site in gaps" :key="site.siteId" class="flex items-baseline justify-between gap-4 px-3.5 py-2.5">
            <span class="text-highlighted">{{ site.name }}</span>
            <span class="text-muted tabular-nums">
              {{
                site.automaticSeconds === null
                  ? t('settings.identification.notComputed')
                  : formatSeconds(site.automaticSeconds)
              }}
            </span>
          </li>
        </ul>

        <!-- With the automatic gap, only while a site still needs it. -->
        <UFormField
          v-if="!automatic || waiting"
          :label="t(automatic ? 'settings.identification.fallbackGap' : 'settings.identification.gap')"
          :description="t(automatic ? 'settings.identification.fallbackGapHint' : 'settings.identification.gapHint')"
        >
          <UInputNumber v-model="seconds" :min="10" :max="3600" :step="10" :format-options="SECONDS" />
        </UFormField>

        <p class="text-muted text-sm">
          {{ t('settings.identification.sameSpecies', { factor: SAME_SPECIES_FACTOR }) }}
          {{ t('settings.identification.note') }}
        </p>
      </form>
    </template>
    <template #footer="{ sheet }">
      <UButton
        type="submit"
        :form="form"
        :label="t('common.save')"
        :loading="saving"
        :class="{ 'ms-auto': !sheet }"
        v-bind="sheet ? SHEET_BUTTON : {}"
      />
    </template>
  </ResponsiveModal>
</template>

<script setup lang="ts">
// How long without a bird ends a visit: computed for each site, or the same number of seconds for all.
const props = defineProps<{
  mode: VisitGapMode;
  gapSeconds: number;
  gaps: VisitGap[];
  save: (_update: { visitGapMode: VisitGapMode; visitGapSeconds: number }) => Promise<boolean>;
}>();
const open = defineModel<boolean>('open', { default: false });

const t = useTranslate();
const { intlLocale } = useFormat();
const form = useId();
const switchId = useId();

const automatic = ref(props.mode === 'auto');
const seconds = ref(props.gapSeconds);
const waiting = computed(() => props.gaps.some(site => site.automaticSeconds === null));

const SECONDS = { style: 'unit', unit: 'second', unitDisplay: 'short' } as const;
const formatSeconds = (value: number) => new Intl.NumberFormat(intlLocale.value, SECONDS).format(value);

const saving = ref(false);
const submit = async () => {
  saving.value = true;
  const saved = await props.save({
    visitGapMode: automatic.value ? 'auto' : 'manual',
    visitGapSeconds: seconds.value,
  });
  saving.value = false;
  if (saved) open.value = false;
};
</script>
