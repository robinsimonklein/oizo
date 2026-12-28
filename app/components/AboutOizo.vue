<template>
  <section class="space-y-1 px-2.5 text-sm" data-about>
    <h2 class="text-muted text-xs font-medium">{{ t('settings.about.title') }}</h2>
    <p class="text-highlighted font-medium select-none" @click="versionClick">Oizo {{ version }}</p>
    <p v-if="newer" class="text-muted">
      {{ t('settings.about.newVersion', { version: newer.version }) }}
      <ULink :to="newer.url" target="_blank" class="text-primary underline">{{
        t('settings.about.releaseNotes')
      }}</ULink>
    </p>
    <i18n-t keypath="settings.about.credits" scope="global" tag="p" class="text-muted text-xs text-pretty">
      <template #ioc>
        <ULink to="https://worldbirdnames.org" target="_blank" class="underline">IOC World Bird List</ULink>
      </template>
      <template #openMeteo>
        <ULink to="https://open-meteo.com" target="_blank" class="underline">Open-Meteo</ULink>
      </template>
    </i18n-t>
  </section>
</template>

<script setup lang="ts">
// At the end of the settings, for every account: the version and the credits. The new version is for administrators,
// who update the instance (`useNewerRelease`).
const t = useTranslate();
const { version } = useRuntimeConfig().public;
const newer = useNewerRelease();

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
