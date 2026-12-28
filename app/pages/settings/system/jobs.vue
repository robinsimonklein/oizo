<template>
  <UDashboardPanel id="settings-system-jobs">
    <template #header>
      <AppNavbar :title="t('jobs.title')" back="/settings/system" back-until="always" />
    </template>

    <template #body>
      <div class="w-full max-w-2xl">
        <UAlert v-if="error" color="error" variant="subtle" :title="t('common.error')" />
        <JobList v-else-if="state" :state="state" @started="refresh()" />
      </div>
    </template>
  </UDashboardPanel>
</template>

<script setup lang="ts">
definePageMeta({ auth: 'admin' });
const t = useTranslate();
useHead({ title: () => `${t('jobs.title')} · Oizo` });

const { state, error, refresh } = useJobs();
</script>
