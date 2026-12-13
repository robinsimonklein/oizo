<template>
  <UDashboardGroup unit="rem" class="flex-col md:flex-row">
    <UDashboardSidebar id="main" :default-size="15" :toggle="false" :ui="{ footer: 'flex-col items-stretch pb-3' }">
      <template #header>
        <ULink to="/" class="text-highlighted px-2.5 font-semibold tracking-tight">Oizo</ULink>
        <ReadOnlyBadge class="ms-auto" />
      </template>

      <UNavigationMenu
        :items="navItems"
        orientation="vertical"
        :ui="{ list: 'space-y-0.5', link: 'gap-2.5 px-3 py-2 text-[0.9375rem]', linkLeadingIcon: 'size-5.5' }"
      />

      <template #footer>
        <SiteSelector block />
        <!-- Account and appearance are handled in one place, the settings: this only leads there. -->
        <UButton
          :label="user?.name"
          to="/settings"
          icon="i-ph-user-circle"
          color="neutral"
          variant="ghost"
          :aria-label="t('settings.myAccount', { name: user?.name })"
        />
      </template>
    </UDashboardSidebar>

    <slot />

    <AppTabBar />

    <ChangePasswordModal v-model:open="passwordOpen" />
  </UDashboardGroup>
</template>

<script setup lang="ts">
const t = useTranslate();
const { user } = useUserSession();
const passwordOpen = usePasswordModal();

// This device's notifications follow the session it is signed in with.
onMounted(syncPushSubscription);

const route = useRoute();
const navItems = computed(() =>
  NAV_ITEMS.map(({ key, icon, activeIcon, to }) => ({
    to,
    icon: isNavActive(to, route.path) ? activeIcon : icon,
    label: t(`nav.${key}`),
  })),
);
</script>
