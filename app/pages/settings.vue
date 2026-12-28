<template>
  <div class="contents">
    <!-- On phones, the list gives way to the open section. -->
    <UDashboardPanel id="settings" class="md:w-80 md:flex-none" :class="{ 'hidden md:flex': inSection }">
      <template #header>
        <AppNavbar :title="t('nav.settings')" />
      </template>

      <template #body>
        <!-- The sites, what is set up once, what is done with the data, and the machine: short lists rather than a long
             one. -->
        <template v-if="isAdmin">
          <section v-for="group in groups" :key="group.key" class="space-y-2">
            <h2 class="text-muted px-2.5 text-xs font-medium">{{ group.label }}</h2>
            <SettingsRows :items="group.items" />
          </section>
        </template>

        <section class="space-y-2">
          <h2 class="text-muted px-2.5 text-xs font-medium">{{ t('settings.myAccount', { name: user?.name }) }}</h2>
          <SettingsRows :items="account">
            <!-- Language and appearance are rows like the others, with their choice on the right: the whole row is tinted,
                 not the select alone. -->
            <li
              v-for="row in choices"
              :key="row.key"
              class="hover:has-[button:hover]:bg-elevated has-[button:active]:bg-elevated has-data-[state=open]:bg-elevated flex h-12 items-center gap-3 ps-3.5 pe-2"
            >
              <UIcon :name="row.icon" class="text-muted size-5.5 shrink-0" />
              <span class="text-highlighted grow text-[0.9375rem] font-medium">{{ row.label }}</span>
              <LocaleSwitcher v-if="row.key === 'language'" in-row class="hover:bg-transparent focus:bg-transparent" />
              <UColorModeSelect v-else variant="ghost" class="hover:bg-transparent focus:bg-transparent" />
            </li>
            <template #column>
              <div
                v-for="row in choices"
                :key="row.key"
                class="text-muted flex items-center gap-1.5 py-0.5 ps-2.5 text-sm font-medium"
              >
                <UIcon :name="row.icon" class="text-dimmed size-5 shrink-0" />
                <span class="grow">{{ row.label }}</span>
                <LocaleSwitcher v-if="row.key === 'language'" in-row size="sm" />
                <UColorModeSelect v-else variant="ghost" size="sm" />
              </div>
            </template>
          </SettingsRows>
        </section>

        <UNavigationMenu :items="about" orientation="vertical" class="max-md:hidden" />

        <!-- Signing out stands apart, last and in red: it is not a setting. On phones, a card of its own. -->
        <UButton
          :label="t('account.signOut')"
          icon="i-ph-sign-out"
          color="error"
          variant="ghost"
          class="max-md:border-default max-md:bg-default w-full max-md:h-12 max-md:justify-center max-md:rounded-lg max-md:border max-md:text-[0.9375rem] md:px-2.5"
          @click="signOut"
        />

        <!-- On a phone, read right there; in the column of a large screen, a page like the others (above). -->
        <section class="space-y-1 px-2.5 pt-4 md:hidden">
          <h2 class="text-muted text-xs font-medium">{{ t('settings.about.title') }}</h2>
          <AboutOizo />
        </section>
      </template>
    </UDashboardPanel>

    <NuxtPage />

    <SiteAddModal v-if="adding" v-model:open="adding" @added="id => navigateTo(`/settings/sites/${id}`)" />
  </div>
</template>

<script setup lang="ts">
import type { SettingsRow } from '~/components/SettingsRows.vue';

const t = useTranslate();
const route = useRoute();
const { user, isAdmin, signOut } = useUserSession();
const passwordOpen = usePasswordModal();
const passkeys = usePasskeys();
const install = useInstall();

const inSection = computed(() => route.path.replace(/\/$/, '') !== '/settings');

const sharesRow = computed(() => ({
  label: t('settings.shares.title'),
  icon: shareIcon(),
  to: '/settings/shares',
}));

const { data: sites } = useSites();
const adding = ref(false);

const groups = computed<{ key: string; label: string; items: SettingsRow[] }[]>(() => [
  {
    key: 'sites',
    label: t('settings.sites.title'),
    items: [
      ...sites.value.map(site => ({ label: site.name, icon: siteIcon(site.type), to: `/settings/sites/${site.id}` })),
      { label: t('settings.sites.add'), icon: 'i-ph-plus', onSelect: () => (adding.value = true) },
    ],
  },
  {
    key: 'setup',
    label: t('settings.groups.setup'),
    items: [
      { label: t('settings.frigate.title'), icon: 'i-ph-plug', to: '/settings/frigate' },
      { label: t('settings.identification.title'), icon: 'i-ph-binoculars', to: '/settings/identification' },
      {
        label: t('settings.integrations.title'),
        icon: 'i-ph-puzzle-piece',
        to: '/settings/integrations',
        active: route.path.startsWith('/settings/integrations'),
      },
    ],
  },
  {
    key: 'data',
    label: t('settings.groups.data'),
    items: [
      { label: t('settings.export.title'), icon: 'i-ph-download-simple', to: '/settings/export' },
      sharesRow.value,
      { label: t('settings.users.title'), icon: 'i-ph-users', to: '/settings/users' },
    ],
  },
  {
    key: 'server',
    label: t('settings.groups.server'),
    items: [
      { label: t('settings.storage.title'), icon: 'i-ph-hard-drives', to: '/settings/storage' },
      {
        label: t('nav.system'),
        icon: 'i-ph-pulse',
        to: '/settings/system',
        active: route.path.startsWith('/settings/system'),
      },
    ],
  },
]);

const account = computed<SettingsRow[]>(() => [
  // Only on a phone, outside the installed application.
  ...(install.available.value
    ? [{ label: t('install.title'), icon: 'i-ph-device-mobile', onSelect: install.install }]
    : []),
  { label: t('settings.notifications.title'), icon: 'i-ph-bell', to: '/settings/notifications' },
  // Among the data for an administrator, who sees everyone's.
  ...(isAdmin.value ? [] : [sharesRow.value]),
  { label: t('account.changePassword'), icon: 'i-ph-key', onSelect: () => (passwordOpen.value = true) },
  // Only where this browser can use them.
  ...(passkeys.available.value
    ? [{ label: t('settings.passkeys.title'), icon: 'i-ph-fingerprint', to: '/settings/passkeys' }]
    : []),
]);

const newer = useNewerRelease();
const about = computed(() => [
  {
    label: t('settings.about.title'),
    icon: 'i-ph-info',
    to: '/settings/about',
    badge: newer.value
      ? { label: t('settings.about.update'), color: 'primary' as const, variant: 'subtle' as const }
      : undefined,
  },
]);

const choices = computed(() => [
  { key: 'language', icon: 'i-ph-translate', label: t('language.label') },
  { key: 'appearance', icon: 'i-ph-circle-half', label: t('settings.appearance') },
]);
</script>
