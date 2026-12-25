<template>
  <UAlert
    v-if="install.due.value"
    v-bind="$attrs"
    color="neutral"
    variant="subtle"
    icon="i-ph-device-mobile"
    :title="t('install.title')"
    :description="t('install.description')"
    :actions="[{ label: t(install.native.value ? 'install.action' : 'install.how'), onClick: install.install }]"
    close
    @update:open="install.later"
  />
  <UAlert
    v-else-if="push.due.value"
    v-bind="$attrs"
    color="neutral"
    variant="subtle"
    icon="i-ph-bell"
    :title="t('permission.notifications.title')"
    :description="t('permission.notifications.description')"
    :actions="[{ label: t('settings.notifications.enable'), onClick: push.enable }]"
    close
    @update:open="push.later"
  />
</template>

<script setup lang="ts">
/**
 * On a phone, what is left to do for Oizo to be at its best, one thing at a time: install it, then, in the installed
 * application, enable the notifications. Each is offered once; the settings keep both.
 */
defineOptions({ inheritAttrs: false });

const t = useTranslate();
const install = useInstall();
const push = usePush();
</script>
