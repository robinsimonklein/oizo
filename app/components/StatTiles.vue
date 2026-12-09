<template>
  <dl
    class="border-default divide-default grid divide-x rounded-lg border"
    :style="{ gridTemplateColumns: `repeat(${tiles.length}, minmax(0, 1fr))` }"
  >
    <component :is="tile.to ? NuxtLink : 'div'" v-for="tile in tiles" :key="tile.label" :to="tile.to" class="px-4 py-3">
      <dt class="text-muted text-sm">{{ tile.label }}</dt>
      <dd class="text-highlighted text-2xl font-semibold tabular-nums">{{ tile.value ?? '–' }}</dd>
    </component>
  </dl>
</template>

<script setup lang="ts">
import { NuxtLink } from '#components';

defineProps<{ tiles: { label: string; value?: string | number; to?: string }[] }>();
</script>
