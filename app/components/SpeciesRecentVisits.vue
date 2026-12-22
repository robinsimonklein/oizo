<template>
  <!-- PROTOTYPE (not for merge): three ways to put a species' recent visits forward, picked by `variant`. -->
  <section v-if="recent.length" class="space-y-2">
    <!-- A: a row of cards, the bird large, to swipe through. -->
    <template v-if="variant === 'strip'">
      <div class="flex items-baseline justify-between gap-3">
        <h3 class="text-highlighted text-sm font-medium">Recent visits</h3>
        <ULink :to="allVisits" class="text-muted hover:text-highlighted inline-flex items-center text-sm">
          See all {{ total }}<UIcon name="i-ph-caret-right" class="size-4" />
        </ULink>
      </div>
      <ul
        class="-mx-4 flex snap-x snap-mandatory scroll-px-4 [scrollbar-width:none] gap-2.5 overflow-x-auto px-4 pb-1 sm:-mx-6 sm:scroll-px-6 sm:px-6"
      >
        <li v-for="visit in recent" :key="visit.id" class="w-36 shrink-0 snap-start">
          <NuxtLink :to="`/visits/${visit.id}`" class="group block">
            <div class="relative overflow-hidden rounded-lg">
              <VisitThumbnail :detection-id="coverOf(visit)" fill wide />
              <UBadge v-if="!visit.endedAt" label="Now" variant="solid" size="sm" class="absolute top-1.5 left-1.5" />
            </div>
            <p class="text-highlighted mt-1.5 truncate text-sm font-medium tabular-nums">
              <DayLabel :at="visit.startedAt" />, <TimeOfDay :at="visit.startedAt" />
            </p>
            <p class="text-muted truncate text-xs">{{ details(visit) }}</p>
          </NuxtLink>
        </li>
      </ul>
    </template>

    <!-- B: the visits list's own rows, the three latest. -->
    <template v-else-if="variant === 'list'">
      <h3 class="text-highlighted text-sm font-medium">Recent visits</h3>
      <div class="-mx-2">
        <div v-for="visit in recent.slice(0, 3)" :key="visit.id">
          <p v-if="dayChanges(visit)" class="text-muted px-2 pt-1 text-xs">
            <DayLabel :at="visit.startedAt" />
          </p>
          <VisitRow :visit="visit" />
        </div>
      </div>
      <ULink :to="allVisits" class="text-highlighted inline-flex items-center text-sm font-medium hover:underline">
        See the {{ total }} visits<UIcon name="i-ph-caret-right" class="size-4" />
      </ULink>
    </template>

    <!-- C: the last visit in a card, and its last two weeks, a day by bar. -->
    <NuxtLink
      v-else
      :to="`/visits/${recent[0]!.id}`"
      class="bg-muted hover:bg-elevated block rounded-lg p-3 transition-colors"
    >
      <div class="flex items-center gap-3">
        <div class="w-28 shrink-0">
          <VisitThumbnail :detection-id="coverOf(recent[0]!)" fill wide />
        </div>
        <div class="min-w-0 grow">
          <p class="text-muted text-xs">Last visit</p>
          <p class="text-highlighted text-sm font-medium tabular-nums">
            <DayLabel :at="recent[0]!.startedAt" />, <TimeOfDay :at="recent[0]!.startedAt" />
          </p>
          <p class="text-muted truncate text-xs">{{ details(recent[0]!) }}</p>
        </div>
        <UIcon name="i-ph-caret-right" class="text-muted size-4 shrink-0" />
      </div>
      <div class="mt-3">
        <div class="flex h-8 items-end gap-1">
          <div
            v-for="day in fortnight"
            :key="day.key"
            class="grow rounded-sm"
            :class="day.count ? 'bg-primary' : 'bg-accented'"
            :style="{ height: day.count ? `${Math.max(25, (day.count / peak) * 100)}%` : '3px' }"
            :title="`${day.count}`"
          />
        </div>
        <div class="text-dimmed mt-1 flex justify-between text-xs">
          <span>2 weeks ago</span><span>{{ fortnightTotal }} visits</span><span>Today</span>
        </div>
      </div>
    </NuxtLink>
  </section>
</template>

<script setup lang="ts">
const props = defineProps<{
  speciesId: number;
  total: number;
  history: { startedAt: string }[];
  variant: 'strip' | 'list' | 'card';
}>();

const t = useTranslate();
const { formatDuration } = useFormat();
const site = useSiteQuery();
const { data: visits } = useFetch<Visit[]>('/api/visits', {
  query: { species: computed(() => props.speciesId), site },
  server: false,
});
const recent = computed(() => (visits.value ?? []).slice(0, 8));
const allVisits = computed(() => ({ path: '/visits', query: { species: props.speciesId } }));

const coverOf = (visit: Visit) => visit.species.find(item => item.id === props.speciesId)?.coverId ?? visit.coverId;
const details = (visit: Visit) => {
  const birds = visit.species.find(item => item.id === props.speciesId)?.birds ?? 1;
  const others = visit.species.filter(item => item.id !== props.speciesId && item.name).map(item => item.name);
  return [
    visit.endedAt ? formatDuration(visit.startedAt, visit.endedAt) : null,
    t('visit.birdCount', { count: birds }),
    others.length ? `with ${others.join(', ')}` : null,
  ]
    .filter(Boolean)
    .join(' · ');
};
const dayChanges = (visit: Visit) => {
  const index = recent.value.indexOf(visit);
  const day = (value: string) => new Date(value).toDateString();
  return index === 0 || day(recent.value[index - 1]!.startedAt) !== day(visit.startedAt);
};

// The last 14 days, today last, counted from the species' history.
const fortnight = computed(() => {
  const days = Array.from({ length: 14 }, (_, index) => {
    const date = new Date();
    date.setHours(0, 0, 0, 0);
    date.setDate(date.getDate() - 13 + index);
    return { key: date.toDateString(), count: 0 };
  });
  for (const visit of props.history) {
    const day = days.find(item => item.key === new Date(visit.startedAt).toDateString());
    if (day) day.count++;
  }
  return days;
});
const peak = computed(() => Math.max(1, ...fortnight.value.map(day => day.count)));
const fortnightTotal = computed(() => fortnight.value.reduce((sum, day) => sum + day.count, 0));
</script>
