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
          <SettingsRows :items="sections" />
        </section>

        <section class="space-y-2">
          <h2 class="text-muted px-2.5 text-xs font-medium">{{ t('settings.myAccount', { name: user?.name }) }}</h2>
          <SettingsRows :items="account">
            <!-- On phones, language and appearance are rows of the same card. -->
            <li class="flex h-12 items-center justify-between gap-3 ps-3.5 pe-2 md:hidden">
              <span class="text-highlighted text-[0.9375rem] font-medium">{{ t('language.label') }}</span>
              <LocaleSwitcher size="sm" />
            </li>
            <li class="flex h-12 items-center justify-between gap-3 ps-3.5 pe-2 md:hidden">
              <span class="text-highlighted text-[0.9375rem] font-medium">{{ t('settings.appearance') }}</span>
              <UColorModeSelect variant="ghost" />
            </li>
          </SettingsRows>
          <div class="hidden items-center justify-between gap-3 px-2.5 py-1.5 md:flex">
            <span class="text-muted text-sm font-medium">{{ t('language.label') }}</span>
            <LocaleSwitcher size="sm" />
          </div>
        </section>
      </template>
    </UDashboardPanel>

    <NuxtPage />
  </div>
</template>

<script setup lang="ts">
import type { SettingsRow } from '~/components/SettingsRows.vue';

const t = useTranslate();
const route = useRoute();
const { user, isAdmin, signOut } = useUserSession();
const passwordOpen = usePasswordModal();

const inSection = computed(() => route.path.replace(/\/$/, '') !== '/settings');

const sections = computed<SettingsRow[]>(() => [
  { label: t('settings.sites.title'), icon: 'i-ph-map-pin', to: '/settings/sites' },
  { label: t('settings.frigate.title'), icon: 'i-ph-plug', to: '/settings/frigate' },
  { label: t('settings.identification.title'), icon: 'i-ph-binoculars', to: '/settings/identification' },
  { label: t('settings.integrations.title'), icon: 'i-ph-puzzle-piece', to: '/settings/integrations' },
  { label: t('settings.shares.title'), icon: 'i-ph-share-network', to: '/settings/shares' },
  { label: t('settings.users.title'), icon: 'i-ph-users', to: '/settings/users' },
  { label: t('settings.storage.title'), icon: 'i-ph-hard-drives', to: '/settings/storage' },
  { label: t('settings.about.title'), icon: 'i-ph-info', to: '/settings/about' },
]);

const account = computed<SettingsRow[]>(() => [
  { label: t('settings.notifications.title'), icon: 'i-ph-bell', to: '/settings/notifications' },
  { label: t('account.changePassword'), icon: 'i-ph-key', onSelect: () => (passwordOpen.value = true) },
  { label: t('account.signOut'), icon: 'i-ph-sign-out', onSelect: signOut },
]);
</script>
