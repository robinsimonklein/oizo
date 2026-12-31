<template>
  <section class="detail:max-w-xl space-y-3.5" data-recap>
    <header>
      <div class="flex items-baseline justify-between gap-3">
        <h2 class="text-highlighted text-[1.0625rem] font-semibold"><DayLabel :at="day" /></h2>
        <ULink :to="wholeDay" class="text-toned text-sm">{{ t('today.wholeDay') }}</ULink>
      </div>
      <p class="text-sm">{{ span }}</p>
    </header>

    <VisitHighlight v-if="highlight" :visit="highlight.visit" :reason="reason" time :site="site" />

    <!-- Of a single visit, the highlight has said it all. -->
    <ul
      v-if="species.length && (visits.length > 1 || !highlight)"
      class="grid grid-cols-2 gap-x-3 gap-y-2.5 sm:grid-cols-3"
    >
      <li v-for="item in species.slice(0, shown)" :key="item.id" class="min-w-0">
        <NuxtLink :to="`/species/${item.id}`" class="group flex items-center gap-2">
          <span class="size-8.5 shrink-0 overflow-hidden rounded-full">
            <VisitThumbnail :detection-id="item.coverId" fill />
          </span>
          <span class="min-w-0">
            <span class="text-highlighted line-clamp-2 text-[0.8125rem] leading-tight font-medium">{{
              item.name
            }}</span>
            <span class="text-muted block text-xs">{{ t('summary.visits', { count: item.visits }) }}</span>
          </span>
        </NuxtLink>
      </li>
      <li v-if="species.length > shown" class="flex items-center">
        <ULink :to="wholeDay" class="text-toned text-sm">
          + {{ t('summary.species', { count: species.length - shown }) }}
        </ULink>
      </li>
    </ul>
  </section>
</template>

<script setup lang="ts">
// A day that is over in a few lines: how much came and when, what stood out, and each species.
const props = defineProps<{
  day: Date;
  /** Its visits, one at least. */
  visits: Visit[];
  /** The species that stand out among them. */
  standouts: Standout[];
  /** Names the site, when several are shown. */
  site?: boolean;
}>();

const MOST_SPECIES = 6;

const t = useTranslate();
const { formatTime } = useFormat();

const wholeDay = computed(() => ({ path: '/visits', query: { day: dayKey(props.day) } }));
const highlight = computed(() => dayHighlight(props.visits, props.standouts));
// The only visit of a day stands out from nothing, unless one of its species does.
const reason = computed(() => {
  const found = highlight.value?.reason;
  return found && (props.visits.length > 1 || isStandout(found)) ? found : null;
});
const species = computed(() => speciesOfVisits(props.visits));
// One more than fits is not hidden behind "+ 1 species", which takes the same room.
const shown = computed(() => (species.value.length > MOST_SPECIES ? MOST_SPECIES - 1 : MOST_SPECIES));

const span = computed(() => {
  const starts = props.visits.map(({ startedAt }) => startedAt).toSorted();
  const [from, to] = [formatTime(starts[0]!), formatTime(starts.at(-1)!)];
  const visits = t('summary.visits', { count: starts.length });
  return from === to ? t('today.visitsAt', { visits, at: from }) : t('today.visitsRange', { visits, from, to });
});
</script>
