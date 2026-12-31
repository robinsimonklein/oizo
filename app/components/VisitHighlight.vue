<template>
  <NuxtLink :to="`/visits/${visit.id}`" class="group detail:max-w-md block" data-highlight>
    <div class="relative flex aspect-5/3 items-center overflow-hidden rounded-xl">
      <VisitThumbnail :detection-id="cover" scene class="transition-transform group-hover:scale-105" />
    </div>
    <p v-if="why" class="text-primary mt-2 flex items-start gap-1.5 text-[0.8125rem] leading-5 font-medium">
      <UIcon :name="why.icon" class="mt-0.5 size-4 shrink-0" />
      <span>{{ why.text }}</span>
    </p>
    <p class="text-[0.9375rem] leading-snug font-medium" :class="why ? 'mt-0.5' : 'mt-2'">
      <VisitSpeciesNames :species="visit.species" :identifying="visit.identifying" />
    </p>
    <p class="text-muted text-[0.8125rem] tabular-nums">
      <template v-if="time"><TimeOfDay :at="visit.startedAt" /> · </template>
      <template v-if="visit.endedAt">{{ formatDuration(visit.startedAt, visit.endedAt) }}</template>
      <template v-if="site"> · {{ visit.site }}</template>
    </p>
  </NuxtLink>
</template>

<script setup lang="ts">
// The visit that stood out in a day, in large.
const props = defineProps<{
  visit: Visit;
  /** Why it stood out, said under the photo: not of the only visit of a day. */
  reason?: HighlightReason | null;
  /** Its time, where nothing next to it says it. */
  time?: boolean;
  /** Names the site, when several are shown. */
  site?: boolean;
}>();

const t = useTranslate();
const { formatDuration } = useFormat();

// The species that stands out, rather than the most seen one.
const cover = computed(
  () => (props.reason && 'species' in props.reason && props.reason.coverId) || visitCover(props.visit),
);

const ICONS = {
  new: 'i-ph-sparkle-fill',
  back: 'i-ph-arrow-u-up-left-bold',
  rare: 'i-ph-diamond-fill',
  together: 'i-ph-users-three-fill',
  several: 'i-ph-bird-fill',
  longest: 'i-ph-timer-fill',
};
const backAfter = (previousAt: string) => {
  const { unit, count } = absenceOf(previousAt, props.visit.startedAt);
  return t(`today.reason.back.${unit}`, { count });
};
const why = computed(() => {
  const { reason, visit } = props;
  if (!reason) return null;
  const icon = ICONS[reason.kind];
  if (!('species' in reason)) return { icon, text: t(`today.reason.${reason.kind}`) };
  const text = reason.kind === 'back' ? backAfter(reason.previousAt!) : t(`today.reason.${reason.kind}`);
  // Which one of them, when several came.
  return { icon, text: visit.species.length > 1 ? t('today.reason.of', { species: reason.species, text }) : text };
});
</script>
