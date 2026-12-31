<template>
  <div class="min-w-0">
    <p class="text-[0.9375rem] leading-5 font-medium">
      <VisitSpeciesNames :species="visit.species" :identifying="visit.identifying" />
      <UIcon
        v-if="visit.favorite"
        name="i-ph-star-fill"
        class="text-warning ms-1 size-3.5 align-[-2px]"
        :aria-label="t('visits.favorite')"
      />
    </p>
    <p class="text-muted mt-0.5 text-[0.8125rem] tabular-nums"><slot /></p>
  </div>
</template>

<script setup lang="ts">
// Who came, in an entry of the day's thread, and a line about it.
defineProps<{ visit: Visit }>();
const t = useTranslate();
</script>
