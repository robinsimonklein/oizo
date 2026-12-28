<template>
  <UDashboardPanel id="settings-about">
    <template #header>
      <AppNavbar :title="t('settings.about.title')" back="/settings" />
    </template>

    <template #body>
      <div class="w-full max-w-2xl space-y-6">
        <div class="space-y-1 text-sm">
          <p class="text-highlighted font-medium select-none" @click="versionClick">Oizo {{ version }}</p>
          <p v-if="newer" class="text-muted">
            {{ t('settings.about.newVersion', { version: newer.version }) }}
            <ULink :to="newer.url" target="_blank" class="text-primary underline">{{
              t('settings.about.releaseNotes')
            }}</ULink>
          </p>
        </div>

        <i18n-t keypath="settings.about.credits" tag="p" class="text-muted text-sm">
          <template #ioc>
            <ULink to="https://worldbirdnames.org" target="_blank" class="underline">IOC World Bird List</ULink>
          </template>
          <template #openMeteo>
            <ULink to="https://open-meteo.com" target="_blank" class="underline">Open-Meteo</ULink>
          </template>
        </i18n-t>
      </div>
    </template>
  </UDashboardPanel>
</template>

<script setup lang="ts">
definePageMeta({ auth: 'admin' });
const t = useTranslate();
const { version } = useRuntimeConfig().public;
const newer = useNewerRelease();
useHead({ title: () => `${t('settings.about.title')} · Oizo` });

// Easter egg: five quick clicks on the version.
let clicks = 0;
let resetTimer: ReturnType<typeof setTimeout> | undefined;
function versionClick() {
  clearTimeout(resetTimer);
  resetTimer = setTimeout(() => (clicks = 0), 1500);
  if (++clicks < 5) return;
  clicks = 0;
  useToast().add({ title: t('settings.about.positive'), icon: 'i-ph-smiley' });
  window.open('https://www.youtube.com/watch?v=p2OFUmv1X94', '_blank', 'noopener');
}
onBeforeUnmount(() => clearTimeout(resetTimer));
</script>
