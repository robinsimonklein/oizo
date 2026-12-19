<template>
  <dl class="flex flex-wrap gap-x-8 gap-y-3">
    <component
      :is="figure.to ? NuxtLink : 'div'"
      v-for="figure in figures"
      :key="figure.label"
      :to="figure.to"
      class="flex flex-col"
      :class="{ group: figure.to }"
    >
      <dt class="text-muted text-sm" :class="{ 'group-hover:text-highlighted': figure.to }">{{ figure.label }}</dt>
      <dd class="flex items-baseline gap-2">
        <span class="text-highlighted text-2xl font-semibold tabular-nums">{{ figure.value ?? '–' }}</span>
        <span v-if="figure.note" class="text-muted text-sm">{{ figure.note }}</span>
      </dd>
    </component>
  </dl>
</template>

<script setup lang="ts">
// The figures of a page, in large and without a frame: a label, the value, and sometimes a note after it.
import { NuxtLink } from '#components';

defineProps<{ figures: { label: string; value?: string | number | null; note?: string; to?: string }[] }>();
</script>
