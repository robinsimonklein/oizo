<template>
  <UDashboardGroup unit="rem" class="flex-col md:flex-row md:pt-[env(safe-area-inset-top)]">
    <!-- Clear of the status bar of an app added to the home screen (`safe-area-inset-top`, see `main.css`). -->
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
      </template>
    </UDashboardSidebar>

    <slot />

    <AppTabBar />

    <ChangePasswordModal v-model:open="passwordOpen" />
    <PasskeyOfferModal />
  </UDashboardGroup>
</template>

<script setup lang="ts">
const t = useTranslate();
const { isAdmin } = useUserSession();
const passwordOpen = usePasswordModal();

// This device's notifications follow the session it is signed in with.
onMounted(syncPushSubscription);

const route = useRoute();
const toReview = useReviewCount();
const { formatNumber } = useFormat();
const navItems = computed(() =>
  navItemsFor(isAdmin.value).map(({ key, icon, activeIcon, to, review }) => ({
    to,
    active: isNavActive(to, route.path),
    icon: isNavActive(to, route.path) ? activeIcon : icon,
    label: t(`nav.${key}`),
    // What is left to review waits behind "Visits".
    ...(review &&
      toReview.value && {
        badge: {
          label: formatNumber(toReview.value),
          color: 'warning' as const,
          variant: 'subtle' as const,
          'aria-label': t('nav.toReview', { count: toReview.value }),
        },
      }),
  })),
);
</script>
