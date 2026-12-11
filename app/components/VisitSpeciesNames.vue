<template>
  <span :class="species.length ? 'text-highlighted' : identifying ? 'shimmer' : 'text-muted'">
    {{ visitSpeciesLabel(t, formatList, { species, identifying }) }}
  </span>
</template>

<script setup lang="ts">
// A visit's species in words, or its identification state: a shimmer runs across the text while it is in progress.
defineProps<{ species: { name: string | null; birds: number }[]; identifying: boolean }>();
const t = useTranslate();
const { formatList } = useFormat();
</script>
