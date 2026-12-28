<template>
  <UDashboardPanel id="settings-about">
    <template #header>
      <AppNavbar :title="t('settings.about.title')" back="/settings" />
    </template>

    <template #body>
      <AboutOizo class="w-full max-w-2xl" />
    </template>
  </UDashboardPanel>
</template>

<script setup lang="ts">
const t = useTranslate();
useHead({ title: () => `${t('settings.about.title')} · Oizo` });
</script>
