<template>
  <span v-if="visit.inProgress ?? !visit.endedAt" class="text-primary flex items-center gap-1.5 text-xs font-medium">
    <span class="bg-primary size-2 animate-pulse rounded-full" />
    {{ t('visits.inProgress') }}
  </span>
  <span v-else-if="visit.toReview && mayEdit" class="text-warning flex items-center gap-1.5 text-xs font-medium">
    <UIcon name="i-ph-seal-question-fill" class="size-4 shrink-0" />
    {{ t('visits.toReview') }}
  </span>
</template>

<script setup lang="ts">
// Where a visit stands, when it calls for attention: in progress (the dot beats, as over the camera) or to review (a
// question mark, never a dot: dots are the species' colors), for the accounts that may review.
// A shared visit says it is in progress by a flag: without times, it has no end either way.
defineProps<{ visit: { endedAt: string | null; toReview?: boolean; inProgress?: boolean } }>();

const t = useTranslate();
const { mayEdit } = useUserSession();
</script>
