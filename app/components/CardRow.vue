<template>
  <!-- Out to the panel's edges, so that the next card shows it scrolls. Out of the tab order: its cards are in it. -->
  <UCarousel
    :items="items"
    :aria-label="label"
    tabindex="-1"
    align="start"
    skip-snaps
    wheel-gestures
    class="-mx-4 sm:-mx-6"
    :ui="{
      viewport: 'touch-pan-y touch-pinch-zoom px-4 sm:px-6',
      container: 'ms-0 gap-3',
      item: 'w-40 basis-auto ps-0',
    }"
  >
    <template #default="{ item }"><slot :item="item" /></template>
  </UCarousel>
</template>

<script setup lang="ts" generic="T extends object">
// Cards in a row to swipe through, each stopping on its start. The carousel moves them itself, sideways only: a native
// `overflow-x` is a vertical scroller too, whose cards can be dragged up and down on an iPhone.
defineProps<{
  items: T[];
  /** What the row holds, for screen readers. */
  label: string;
}>();
defineSlots<{ default(_props: { item: T }): unknown }>();
</script>
