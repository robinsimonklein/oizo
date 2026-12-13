<template>
  <span v-if="!visit.endedAt" class="text-primary flex items-center gap-1.5 text-xs font-medium">
    <span class="bg-primary size-2 animate-pulse rounded-full" />
    {{ t('visits.inProgress') }}
  </span>
  <span v-else-if="visit.toReview" class="text-warning flex items-center gap-1.5 text-xs font-medium">
    <span class="bg-warning size-2 rounded-full" />
    {{ t('visits.toReview') }}
  </span>
</template>

<script setup lang="ts">
// Where a visit stands, when it calls for attention: in progress (the dot beats, as over the camera) or to review.
defineProps<{ visit: Pick<Visit, 'endedAt' | 'toReview'> }>();

const t = useTranslate();
</script>
