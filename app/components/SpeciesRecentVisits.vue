<template>
  <section v-if="visits?.length" class="space-y-2">
    <div class="flex items-baseline justify-between gap-3">
      <h3 class="text-highlighted text-sm font-medium">{{ t('species.recentVisits') }}</h3>
      <ULink
        :to="{ path: '/visits', query: { species: speciesId } }"
        class="text-muted hover:text-highlighted inline-flex items-center text-sm"
      >
        {{ t('species.seeAllVisits', { count: total }) }}<UIcon name="i-ph-caret-right" class="size-4" />
      </ULink>
    </div>
    <!-- Out to the panel's edges, so that the next card shows it scrolls; each stops on its start. -->
    <ul
      class="-mx-4 flex snap-x snap-mandatory scroll-px-4 [scrollbar-width:none] gap-2.5 overflow-x-auto px-4 pb-1 sm:-mx-6 sm:scroll-px-6 sm:px-6"
    >
      <li v-for="visit in visits" :key="visit.id" class="w-36 shrink-0 snap-start">
        <NuxtLink :to="`/visits/${visit.id}`" class="group block">
          <div class="relative overflow-hidden rounded-lg">
            <VisitThumbnail
              :detection-id="own(visit)?.coverId ?? visit.coverId"
              fill
              wide
              class="transition-transform group-hover:scale-105"
            />
            <UBadge
              v-if="!visit.endedAt"
              :label="t('visits.inProgress')"
              variant="solid"
              size="sm"
              class="absolute top-1.5 left-1.5"
            />
          </div>
          <p class="text-highlighted mt-1.5 truncate text-sm font-medium tabular-nums">
            <DayLabel :at="visit.startedAt" short />, <TimeOfDay :at="visit.startedAt" />
          </p>
          <p class="text-muted truncate text-xs">{{ details(visit) }}</p>
        </NuxtLink>
      </li>
    </ul>
  </section>
</template>

<script setup lang="ts">
// A species' latest visits, the most recent first, as a row of cards to swipe through: its own bird in each, rather
// than the visit's, then when it came, how long, how many of its birds and who else was there.
const props = defineProps<{ speciesId: number; /** All its visits, for the link to them. */ total: number }>();

const RECENT = 8;

const t = useTranslate();
const { formatDuration } = useFormat();
const site = useSiteQuery();
const { data: visits } = useFetch<Visit[]>('/api/visits', {
  query: { species: computed(() => props.speciesId), site, limit: RECENT },
  server: false,
});

const own = (visit: Visit) => visit.species.find(item => item.id === props.speciesId);
const details = (visit: Visit) => {
  const others = visit.species.filter(item => item.id !== props.speciesId && item.name).map(item => item.name);
  return [
    visit.endedAt && formatDuration(visit.startedAt, visit.endedAt),
    t('visit.birdCount', { count: own(visit)?.birds ?? 1 }),
    others.length && t('species.withOthers', { species: others.join(', ') }),
  ]
    .filter(Boolean)
    .join(' · ');
};
</script>
