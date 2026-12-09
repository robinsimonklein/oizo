<template>
  <UDashboardPanel id="settings-frigate">
    <template #header>
      <AppNavbar :title="t('settings.frigate.title')" back="/settings" />
    </template>

    <template #body>
      <div class="w-full max-w-2xl space-y-6">
        <BrokerStatusAlert />
        <UAlert v-if="error" color="error" variant="subtle" :title="t('settings.loadFailed')" />
        <FrigateConnectionForm v-else-if="settings" :settings="settings" />
      </div>
    </template>
  </UDashboardPanel>
</template>

<script setup lang="ts">
definePageMeta({ auth: 'admin' });
const t = useTranslate();
useHead({ title: () => `${t('settings.frigate.title')} · Oizo` });

const { settings, error } = useAppSettings();
</script>
