<template>
  <UDashboardPanel id="visit-empty" class="detail:flex hidden">
    <template #body>
      <UEmpty variant="naked" icon="i-lucide-image" :description="t('visits.select')" class="flex-1" />
    </template>
  </UDashboardPanel>
</template>

<script setup lang="ts">
const t = useTranslate();
useHead({ title: () => `${t('nav.visits')} · Oizo` });
</script>
