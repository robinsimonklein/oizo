<template>
  <ResponsiveModal v-model:open="helpOpen" :title="t(inApp ? 'install.inApp.title' : 'install.help')">
    <template #body>
      <ol class="space-y-4">
        <li v-for="(step, index) in steps" :key="step.text" class="flex items-center gap-3">
          <span
            class="bg-elevated text-primary flex size-10 shrink-0 items-center justify-center rounded-full"
            aria-hidden="true"
          >
            <UIcon :name="step.icon" class="size-5.5" />
          </span>
          <p class="text-highlighted text-[0.9375rem]">
            <span class="text-muted">{{ index + 1 }}.</span> {{ step.text }}
          </p>
        </li>
      </ol>
      <!-- An installed application of iOS has a storage of its own: whoever just signed in here has to do it again. -->
      <p v-if="guide === 'ios' && user" class="text-muted mt-4 text-sm">
        {{ t('install.ios.signIn', { name: user.name }) }}
      </p>
    </template>
    <template #footer>
      <UButton :label="t('install.gotIt')" size="lg" block @click="helpOpen = false" />
    </template>
  </ResponsiveModal>
</template>

<script setup lang="ts">
/** How to install Oizo by hand, in three steps, for the browsers that do not do it themselves (`useInstall`). */
const t = useTranslate();
const { guide, helpOpen } = useInstall();
const { user } = useUserSession();

const inApp = computed(() => guide.value?.endsWith('in-app'));

const steps = computed(() => {
  if (inApp.value) {
    return [
      { icon: 'i-ph-dots-three', text: t('install.inApp.menu') },
      {
        icon: 'i-ph-browser',
        text: t('install.inApp.open', { browser: guide.value === 'ios-in-app' ? 'Safari' : 'Chrome' }),
      },
    ];
  }
  if (guide.value === 'android') {
    return [
      { icon: 'i-ph-dots-three-vertical', text: t('install.android.menu') },
      { icon: 'i-ph-device-mobile', text: t('install.android.add') },
      { icon: 'i-ph-check', text: t('install.android.confirm') },
    ];
  }
  return [
    { icon: 'i-ph-export', text: t('install.ios.share') },
    { icon: 'i-ph-plus-square', text: t('install.ios.add') },
    { icon: 'i-ph-check', text: t('install.ios.confirm') },
  ];
});
</script>
