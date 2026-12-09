<template>
  <span :class="species ? 'text-highlighted' : identifying ? 'shimmer' : 'text-muted'">
    {{ speciesLabel(t, { species, identifying }) }}
  </span>
</template>

<script setup lang="ts">
// Species name, or the identification state: a shimmer runs across the text while it is in progress.
defineProps<{ species: string | null; identifying: boolean }>();
const t = useTranslate();
</script>
