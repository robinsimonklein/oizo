<template>
  <UDashboardPanel id="settings-shares">
    <template #header>
      <AppNavbar :title="t('settings.shares.title')" back="/settings" />
    </template>

    <template #body>
      <div class="w-full max-w-2xl space-y-4">
        <p class="text-muted text-sm">{{ t('settings.shares.hint') }}</p>
        <UAlert v-if="error" color="error" variant="subtle" :title="t('share.loadFailed')" />
        <ul v-else-if="shares.length" class="divide-default border-default divide-y rounded-lg border">
          <li v-for="share in shares" :key="share.id">
            <ShareRow :share="share" with-target @revoked="refresh()" />
          </li>
        </ul>
        <p v-else-if="status === 'success'" class="text-muted text-sm">{{ t('settings.shares.empty') }}</p>
      </div>
    </template>
  </UDashboardPanel>
</template>

<script setup lang="ts">
definePageMeta({ auth: 'admin' });
const t = useTranslate();
useHead({ title: () => `${t('settings.shares.title')} · Oizo` });

const { data: shares, error, status, refresh } = useFetch<Share[]>('/api/shares', { default: () => [] });
</script>
