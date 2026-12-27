<template>
  <UDashboardPanel id="settings-empty" class="hidden md:flex">
    <template #body>
      <UEmpty variant="naked" icon="i-ph-gear" :description="t('settings.chooseSection')" class="flex-1" />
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
const { data: sites, status } = useSites();
onMounted(() =>
  watchEffect(() => {
    if (!isAdmin.value || !wide.value || !['success', 'error'].includes(status.value)) return;
    const [first] = sites.value;
    void navigateTo(first ? `/settings/sites/${first.id}` : '/settings/frigate', { replace: true });
  }),
);
</script>
