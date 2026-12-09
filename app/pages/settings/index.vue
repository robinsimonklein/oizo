<template>
  <UDashboardPanel id="settings-empty" class="hidden md:flex">
    <template #body>
      <UEmpty variant="naked" icon="i-lucide-settings" :description="t('settings.chooseSection')" class="flex-1" />
    </template>
  </UDashboardPanel>
</template>

<script setup lang="ts">
const t = useTranslate();
useHead({ title: () => `${t('nav.settings')} · Oizo` });

// On large screens, the list of sections is already on the left: the first one opens directly. On phones, this
// page is the list itself, so it stays displayed.
const { isAdmin } = useUserSession();
const wide = useMediaQuery('(min-width: 768px)');
onMounted(() => {
  if (isAdmin.value && wide.value) navigateTo('/settings/sites', { replace: true });
});
</script>
