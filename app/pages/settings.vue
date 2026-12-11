<template>
  <div class="contents">
    <!-- On phones, the list gives way to the open section. -->
    <UDashboardPanel id="settings" class="md:w-80 md:flex-none" :class="{ 'hidden md:flex': inSection }">
      <template #header>
        <AppNavbar :title="t('nav.settings')" />
      </template>

      <template #body>
        <section v-if="isAdmin" class="space-y-2">
          <h2 class="text-muted px-2.5 text-xs font-medium">{{ t('settings.application') }}</h2>
          <UNavigationMenu :items="sections" orientation="vertical" />
        </section>

        <section class="space-y-2">
          <h2 class="text-muted px-2.5 text-xs font-medium">{{ t('settings.myAccount', { name: user?.name }) }}</h2>
          <UNavigationMenu :items="account" orientation="vertical" />
          <div class="flex items-center justify-between gap-3 px-2.5 py-1.5">
            <span class="text-muted text-sm font-medium">{{ t('language.label') }}</span>
            <LocaleSwitcher size="sm" />
          </div>
          <div class="flex items-center justify-between px-2.5 py-1.5 md:hidden">
            <span class="text-muted text-sm font-medium">{{ t('settings.appearance') }}</span>
            <UColorModeSelect />
          </div>
        </section>
      </template>
    </UDashboardPanel>

    <NuxtPage />
  </div>
</template>

<script setup lang="ts">
import type { NavigationMenuItem } from '@nuxt/ui';

const t = useTranslate();
const route = useRoute();
const { user, isAdmin, signOut } = useUserSession();
const passwordOpen = usePasswordModal();

const inSection = computed(() => route.path.replace(/\/$/, '') !== '/settings');

const sections = computed<NavigationMenuItem[]>(() => [
  { label: t('settings.sites.title'), icon: 'i-lucide-map-pin', to: '/settings/sites' },
  { label: t('settings.frigate.title'), icon: 'i-lucide-plug', to: '/settings/frigate' },
  { label: t('settings.identification.title'), icon: 'i-lucide-scan-search', to: '/settings/identification' },
  { label: t('settings.integrations.title'), icon: 'i-lucide-blocks', to: '/settings/integrations' },
  { label: t('settings.shares.title'), icon: 'i-lucide-share-2', to: '/settings/shares' },
  { label: t('settings.users.title'), icon: 'i-lucide-users', to: '/settings/users' },
  { label: t('settings.storage.title'), icon: 'i-lucide-hard-drive', to: '/settings/storage' },
  { label: t('settings.about.title'), icon: 'i-lucide-info', to: '/settings/about' },
]);

const account = computed<NavigationMenuItem[]>(() => [
  { label: t('settings.notifications.title'), icon: 'i-lucide-bell', to: '/settings/notifications' },
  { label: t('account.changePassword'), icon: 'i-lucide-key-round', onSelect: () => (passwordOpen.value = true) },
  { label: t('account.signOut'), icon: 'i-lucide-log-out', onSelect: signOut },
]);
</script>
