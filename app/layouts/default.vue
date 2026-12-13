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
        <div class="flex items-center gap-1">
          <UDropdownMenu :items="accountItems" :content="{ align: 'start' }">
            <UButton :label="user?.name" icon="i-ph-user-circle" color="neutral" variant="ghost" class="min-w-0 grow" />
          </UDropdownMenu>
          <ColorModeMenu />
        </div>
      </template>
    </UDashboardSidebar>

    <slot />

    <AppTabBar />

    <ChangePasswordModal v-model:open="passwordOpen" />
  </UDashboardGroup>
</template>

<script setup lang="ts">
import type { DropdownMenuItem } from '@nuxt/ui';

const t = useTranslate();
const { user, signOut } = useUserSession();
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
const accountItems = computed<DropdownMenuItem[]>(() => [
  { label: t('account.changePassword'), icon: 'i-ph-key', onSelect: () => (passwordOpen.value = true) },
  { label: t('account.signOut'), icon: 'i-ph-sign-out', onSelect: signOut },
]);
</script>
