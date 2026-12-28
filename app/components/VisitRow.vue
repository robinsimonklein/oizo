<template>
  <ULink
    :to="to ?? { path: `/visits/${visit.id}`, query }"
    class="hover:bg-muted flex items-center gap-3 rounded-lg p-2 -outline-offset-2"
    active-class="bg-elevated"
  >
    <!-- When, in a column of its own, as in a notebook. -->
    <p class="w-11 shrink-0 text-end tabular-nums">
      <TimeOfDay v-if="times" :at="visit.startedAt" class="text-highlighted block text-sm font-medium" />
      <span class="block text-xs whitespace-nowrap" :class="times ? 'text-muted' : 'text-highlighted'">
        {{ length }}
      </span>
    </p>
    <VisitThumbnails :covers="visit.species.map(item => item.coverId)" :fallback="visit.coverId" :base="base" />
    <div class="min-w-0 grow">
      <p class="text-highlighted line-clamp-2 text-sm font-medium">
        <VisitSpeciesNames :species="visit.species" :identifying="visit.identifying ?? false" />
        <UIcon
          v-if="visit.favorite"
          name="i-ph-star-fill"
          class="text-warning ms-1 size-3.5 align-[-2px]"
          :aria-label="t('visits.favorite')"
        />
      </p>
      <!-- Its state on this line: the names keep the whole width. -->
      <div class="flex items-center justify-between gap-2">
        <p class="text-muted truncate text-sm">
          {{ t('visit.birdCount', { count: birds }) }}<template v-if="site"> · {{ visit.site }}</template>
        </p>
        <VisitState :visit="visit" class="shrink-0" />
      </div>
    </div>
  </ULink>
</template>

<script setup lang="ts">
// A visit in a list: the visits page's, or a shared site's (its own link, its images asked for through it, maybe
// without times).
const props = withDefaults(
  defineProps<{
    visit: Pick<Visit, 'id' | 'startedAt' | 'endedAt' | 'coverId'> &
      Partial<Pick<Visit, 'identifying' | 'favorite' | 'toReview' | 'site' | 'birds'>> & {
        species: (Visit['species'][number] | PublicVisit['species'][number])[];
        /** A shared visit's: seconds of presence, its only length without times. */
        duration?: number | null;
        inProgress?: boolean;
      };
    /** Names the site, when several are listed. */
    site?: boolean;
    to?: string;
    base?: string;
    /** Its time of day shown. */
    times?: boolean;
  }>(),
  { to: undefined, base: undefined, times: true },
);

const t = useTranslate();
const { formatDuration, formatGap } = useFormat();

// Short enough for its column: seconds under a minute, whole minutes beyond. A shared visit without times has only its
// seconds of presence.
const length = computed(() => {
  const { startedAt, endedAt, duration, inProgress } = props.visit;
  if (inProgress) return '…';
  const seconds = endedAt ? (Date.parse(endedAt) - Date.parse(startedAt)) / 1000 : duration;
  if (seconds == null) return '…';
  return seconds < 60 ? formatDuration(new Date(0), new Date(seconds * 1000)) : formatGap(Math.round(seconds / 60));
});

// Each species' headcount, together.
const birds = computed(() => props.visit.species.reduce((sum, item) => sum + item.birds, 0));

// From the filtered list, the detail view keeps the filter.
const route = useRoute();
const query = computed(() => (route.path.startsWith('/visits') ? route.query : {}));
</script>
