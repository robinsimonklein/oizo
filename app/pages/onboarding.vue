<template>
  <UContainer class="flex min-h-dvh max-w-lg flex-col justify-center gap-6 py-12">
    <div class="space-y-1">
      <div class="flex items-start gap-3">
        <h1 class="text-highlighted text-2xl font-semibold">{{ t('onboarding.title') }}</h1>
        <LocaleSwitcher class="ms-auto" />
      </div>
      <p class="text-muted">{{ t('onboarding.description') }}</p>
    </div>

    <NotificationTypeList v-if="state" :types="TYPES" :selected="state.types" @toggle="toggle" />

    <UAlert
      v-if="push.needsInstall.value"
      color="neutral"
      variant="subtle"
      icon="i-ph-export"
      :title="t('onboarding.installTitle')"
      :description="t('onboarding.installHint')"
    />
    <UAlert
      v-else-if="push.ready.value && !push.supported.value"
      color="neutral"
      variant="subtle"
      icon="i-ph-bell-slash"
      :title="t('settings.notifications.unavailable')"
      :description="t(push.insecure.value ? 'onboarding.insecureHint' : 'onboarding.unsupportedHint')"
    />
    <UAlert
      v-else-if="push.permission.value === 'denied'"
      color="warning"
      variant="subtle"
      icon="i-ph-bell-slash"
      :title="t('settings.notifications.denied')"
      :description="t('onboarding.deniedHint')"
    />

    <!-- A passkey, offered here once rather than left to find in the settings. Leaving the screen counts as "not now". -->
    <UAlert
      v-if="offer.due.value"
      color="neutral"
      variant="subtle"
      icon="i-ph-fingerprint"
      :title="t('settings.passkeys.offer.title')"
      :description="t('settings.passkeys.offer.description')"
      :actions="[
        { label: t('settings.passkeys.offer.create'), color: 'neutral', variant: 'outline', onClick: offer.create },
      ]"
    />

    <div class="space-y-2">
      <template v-if="canEnable">
        <UButton
          :label="t('settings.notifications.enable')"
          icon="i-ph-bell"
          size="lg"
          block
          :loading="leaving || push.busy.value"
          @click="enable"
        />
        <UButton
          :label="t('onboarding.later')"
          color="neutral"
          variant="ghost"
          size="lg"
          block
          :disabled="leaving || push.busy.value"
          @click="leave"
        />
      </template>
      <UButton v-else :label="t('welcome.continue')" size="lg" block :loading="leaving" @click="leave" />
      <p class="text-muted text-center text-xs">{{ t('onboarding.settingsHint') }}</p>
    </div>
  </UContainer>
</template>

<script setup lang="ts">
import type { NotificationType } from '~~/shared/utils/notification';

definePageMeta({ layout: false });
const t = useTranslate();
useHead({ title: () => `${t('onboarding.pageTitle')} · Oizo` });

/** The two that are a matter of taste; the others are in the settings. */
const TYPES: NotificationType[] = ['evening_summary', 'visit'];

const toast = useToast();
const push = usePush();
const { finish, postpone } = useOnboarding();
const offer = usePasskeyOffer();
const { state, toggle, save } = useNotificationPreferences();

const canEnable = computed(() => push.supported.value && push.permission.value !== 'denied' && !push.subscribed.value);

const leaving = ref(false);
const leave = async () => {
  leaving.value = true;
  try {
    await save();
    if (offer.due.value) offer.later();
    if (push.needsInstall.value) postpone();
    else await finish();
    await navigateTo('/', { replace: true });
  } catch {
    toast.add({ title: t('settings.rejected'), color: 'error' });
  } finally {
    leaving.value = false;
  }
};

const enable = async () => {
  try {
    // Asked first, right on the tap: iOS refuses the question once something else has been awaited.
    if (!(await push.subscribe())) return;
  } catch {
    toast.add({ title: t('settings.notifications.activationFailed'), color: 'error' });
    return;
  }
  await leave();
};
</script>
