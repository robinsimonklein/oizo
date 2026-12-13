<template>
  <ULink
    :to="{ path: `/visits/${visit.id}`, query }"
    class="hover:bg-muted flex items-center gap-3 rounded-none p-3 -outline-offset-3"
    active-class="bg-elevated"
  >
    <VisitThumbnails :covers="visit.species.map(item => item.coverId)" :fallback="visit.coverId" />
    <div class="min-w-0 grow">
      <p class="text-highlighted truncate text-sm font-medium">
        <VisitSpeciesNames :species="visit.species" :identifying="visit.identifying" />
        <UIcon
          v-if="visit.favorite"
          name="i-ph-star-fill"
          class="text-warning ms-1 size-3.5 align-[-2px]"
          :aria-label="t('visits.favorite')"
        />
      </p>
      <p class="text-muted text-sm tabular-nums">
        <TimeOfDay :at="visit.startedAt" />
        <template v-if="visit.endedAt"> · {{ formatDuration(visit.startedAt, visit.endedAt) }}</template>
        · {{ visit.site }}
      </p>
    </div>
    <UBadge v-if="!visit.endedAt" :label="t('visits.inProgress')" variant="subtle" />
    <UBadge v-else-if="visit.toReview" :label="t('visits.toReview')" color="warning" variant="subtle" />
  </ULink>
</template>

<script setup lang="ts">
defineProps<{ visit: Visit }>();

const t = useTranslate();
const { formatDuration } = useFormat();

// From the filtered list, the detail view keeps the filter.
const route = useRoute();
const query = computed(() => (route.path.startsWith('/visits') ? route.query : {}));
</script>
