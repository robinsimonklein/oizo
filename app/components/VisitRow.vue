<template>
  <ULink
    :to="{ path: `/visits/${visit.id}`, query }"
    class="hover:bg-muted flex items-center gap-3 rounded-lg p-2 -outline-offset-2"
    active-class="bg-elevated"
  >
    <!-- When, in a column of its own, as in a notebook. -->
    <p class="w-11 shrink-0 text-end tabular-nums">
      <TimeOfDay :at="visit.startedAt" class="text-highlighted block text-sm font-medium" />
      <span class="text-muted block text-xs whitespace-nowrap">{{ length }}</span>
    </p>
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
      <p class="text-muted truncate text-sm">
        {{ t('visit.birdCount', { count: birds }) }}<template v-if="site"> · {{ visit.site }}</template>
      </p>
    </div>
    <VisitState :visit="visit" class="shrink-0" />
  </ULink>
</template>

<script setup lang="ts">
const props = defineProps<{ visit: Visit; /** Names the site, when several are listed. */ site?: boolean }>();

const t = useTranslate();
const { formatDuration, formatGap } = useFormat();

// Short enough for its column: seconds under a minute, whole minutes beyond.
const length = computed(() => {
  const { startedAt, endedAt } = props.visit;
  if (!endedAt) return '…';
  const seconds = (Date.parse(endedAt) - Date.parse(startedAt)) / 1000;
  return seconds < 60 ? formatDuration(startedAt, endedAt) : formatGap(Math.round(seconds / 60));
});

// Each species' headcount, together.
const birds = computed(() => props.visit.species.reduce((sum, item) => sum + item.birds, 0));

// From the filtered list, the detail view keeps the filter.
const route = useRoute();
const query = computed(() => (route.path.startsWith('/visits') ? route.query : {}));
</script>
