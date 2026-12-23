<template>
  <ul class="text-muted flex flex-wrap gap-x-3 gap-y-1 text-xs" :aria-label="t('stats.legend')" data-legend>
    <li v-for="item in items" :key="item.id" class="flex items-center gap-1.5">
      <span class="size-2 shrink-0 rounded-full" :style="{ background: item.color }" />{{ item.name }}
    </li>
    <li v-if="others" class="flex items-center gap-1.5">
      <span class="size-2 shrink-0 rounded-full" :style="{ background: OTHER_COLOR }" />{{ t('stats.otherSpecies') }}
    </li>
  </ul>
</template>

<script setup lang="ts">
// What the colors of a chart stacked by species stand for: the colored species in the order of their ranking, and the
// gray of all the others when there are some.
const props = defineProps<{
  /** The species of the chart, the most present first. */
  species: { id: number; name: string }[];
  colors: Map<number, string>;
}>();

const t = useTranslate();

const items = computed(() =>
  props.species.flatMap(({ id, name }) => (props.colors.has(id) ? [{ id, name, color: props.colors.get(id)! }] : [])),
);
const others = computed(() => props.species.length > items.value.length);
</script>
