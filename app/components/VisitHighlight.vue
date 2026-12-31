<template>
  <NuxtLink :to="`/visits/${visit.id}`" class="group block" data-highlight>
    <div class="relative flex aspect-5/3 items-center overflow-hidden rounded-xl">
      <VisitThumbnail :detection-id="visitCover(visit)" scene class="transition-transform group-hover:scale-105" />
      <UBadge v-if="badge" :label="t('today.highlight')" variant="solid" size="sm" class="absolute top-2 left-2" />
    </div>
    <p class="mt-2 text-[0.9375rem] leading-snug font-medium">
      <VisitSpeciesNames :species="visit.species" :identifying="visit.identifying" />
    </p>
    <p class="text-muted text-[0.8125rem] tabular-nums">
      <template v-if="time"><TimeOfDay :at="visit.startedAt" /> · </template>
      <template v-if="badge">{{ t(`today.${highlightReason(visit)}`) }} · </template>
      <template v-if="visit.endedAt">{{ formatDuration(visit.startedAt, visit.endedAt) }}</template>
      <template v-if="site"> · {{ visit.site }}</template>
    </p>
  </NuxtLink>
</template>

<script setup lang="ts">
// The visit that stood out in a day, in large.
defineProps<{
  visit: Visit;
  /** Says that it stood out, and why: not of the only visit of a day. */
  badge?: boolean;
  /** Its time, where nothing next to it says it. */
  time?: boolean;
  /** Names the site, when several are shown. */
  site?: boolean;
}>();

const t = useTranslate();
const { formatDuration } = useFormat();
</script>
