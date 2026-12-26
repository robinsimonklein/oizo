<template>
  <!-- Out to the panel's edges, so that the next card shows it scrolls. Out of the tab order: its cards are in it. -->
  <UCarousel
    :items="items"
    :aria-label="label"
    tabindex="-1"
    align="start"
    skip-snaps
    wheel-gestures
    :breakpoints="breakpoints"
    :class="grid ? '-mx-4 sm:mx-0' : '-mx-4 sm:-mx-6'"
    :ui="{
      viewport: ['touch-pan-y touch-pinch-zoom px-4', grid ? 'sm:overflow-visible sm:px-0' : 'sm:px-6'],
      container: ['ms-0 gap-3', grid && 'sm:grid sm:grid-cols-3 sm:gap-y-4 xl:grid-cols-6'],
      item: ['w-40 basis-auto ps-0', grid && 'sm:w-auto'],
    }"
  >
    <template #default="{ item }"><slot :item="item" /></template>
  </UCarousel>
</template>

<script setup lang="ts" generic="T extends object">
// Cards in a row to swipe through, each stopping on its start. The carousel moves them itself, sideways only: a native
// `overflow-x` is a vertical scroller too, whose cards can be dragged up and down on an iPhone.
const props = defineProps<{
  items: T[];
  /** What the row holds, for screen readers. */
  label: string;
  /** All the cards at once, in a grid, when the screen is wider than a phone. */
  grid?: boolean;
}>();
defineSlots<{ default(_props: { item: T }): unknown }>();

// From Tailwind's `sm`, where the grid begins. Computed, as a new object would start the carousel over.
const breakpoints = computed(() => (props.grid ? { '(min-width: 40rem)': { active: false } } : undefined));
</script>
