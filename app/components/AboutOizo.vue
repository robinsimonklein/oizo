<template>
  <div class="text-sm" data-about>
    <p class="text-highlighted font-medium select-none" @click="versionClick">Oizo {{ version }}</p>
    <p v-if="newer" class="text-muted mt-1">
      {{ t('settings.about.newVersion', { version: newer.version }) }}
      <ULink :to="newer.url" target="_blank" class="text-primary underline">{{
        t('settings.about.releaseNotes')
      }}</ULink>
    </p>
    <i18n-t
      keypath="settings.about.credits"
      scope="global"
      tag="p"
      class="text-muted mt-3 text-xs text-pretty md:text-sm"
    >
      <template #ioc>
        <ULink to="https://worldbirdnames.org" target="_blank" class="underline">IOC World Bird List</ULink>
      </template>
      <template #openMeteo>
        <ULink to="https://open-meteo.com" target="_blank" class="underline">Open-Meteo</ULink>
      </template>
    </i18n-t>
  </div>
</template>

<script setup lang="ts">
// The version and the credits, for every account: at the end of the settings on a phone, on a page of their own from
// 768 px, where the settings are a menu. The new version is for administrators,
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
