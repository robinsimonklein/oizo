<template>
  <ul class="text-muted flex flex-wrap gap-x-3 gap-y-1 text-xs">
    <li v-for="item in items" :key="item.label" class="flex items-center gap-1.5">
      <span class="size-2 rounded-full" :style="{ background: item.color }" />
      {{ item.label }}
    </li>
  </ul>
</template>

<script setup lang="ts">
// Compact legend of the stacked charts: one dot per species.
defineProps<{ items: { label: string; color: string }[] }>();
</script>
