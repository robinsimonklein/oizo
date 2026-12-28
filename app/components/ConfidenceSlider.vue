<template>
  <div class="space-y-3">
    <USlider
      v-model="range"
      :min="0"
      :max="100"
      :step="5"
      size="lg"
      :aria-label="t('settings.identification.confidence')"
      :style="{ '--sure': `${range[1]}%` }"
      :ui="{
        track: 'bg-[linear-gradient(to_right,var(--species-other)_var(--sure),var(--ui-primary)_var(--sure))]',
        range: 'bg-(--species-2)',
      }"
      @change="commit"
    />
    <dl class="grid grid-cols-3 text-[0.8125rem]">
      <div v-for="(zone, index) in zones" :key="zone.label" :class="['', 'text-center', 'text-end'][index]">
        <dt class="text-highlighted font-medium">{{ zone.label }}</dt>
        <dd class="text-muted tabular-nums">{{ zone.range }}</dd>
      </div>
    </dl>
  </div>
</template>

<script setup lang="ts">
// How sure the model must be: one bar for the two thresholds, what falls between them being to review.
type Scores = { minSpeciesScore: number; sureSpeciesScore: number };
const props = defineProps<Scores & { save: (_scores: Scores) => Promise<boolean> }>();

const t = useTranslate();
const { formatPercent } = useFormat();

const saved = () => [props.minSpeciesScore, props.sureSpeciesScore].map(score => Math.round(score * 100));
const range = ref(saved());
watch(saved, scores => (range.value = scores));
// Saved as soon as a handle is let go; refused, the handles go back.
const commit = async () => {
  // With the keyboard, the slider says it is done before it gives the new value.
  await nextTick();
  const [min, sure] = range.value as [number, number];
  if (!(await props.save({ minSpeciesScore: min / 100, sureSpeciesScore: sure / 100 }))) range.value = saved();
};

const zones = computed(() => {
  const [min, sure] = range.value.map(value => formatPercent(value / 100));
  return [
    { label: t('visit.unknownSpecies'), range: t('settings.identification.below', { value: min }) },
    { label: t('visits.toReview'), range: t('settings.identification.between', { from: min, to: sure }) },
    { label: t('settings.identification.recognized'), range: t('settings.identification.from', { value: sure }) },
  ];
});
</script>
