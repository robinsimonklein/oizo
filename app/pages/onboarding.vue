<template>
  <div class="fixed inset-0 overflow-y-auto pt-[env(safe-area-inset-top)]">
    <!-- Pinned to the screen, as the application's own layout: a page as high as the screen would add the room kept for
         the status bar (`main.css`), and end below it in the installed application. -->
    <UContainer class="flex min-h-full max-w-lg flex-col gap-6 py-6">
      <LocaleSwitcher class="ms-auto" />

      <div v-if="screen" :key="step" class="my-auto space-y-6">
        <div class="flex flex-col items-center gap-5 text-center">
          <img v-if="step === 'install'" src="/icon-192.png" alt="" class="size-18 rounded-md" />
          <span v-else class="bg-elevated text-primary flex size-18 items-center justify-center rounded-full">
            <UIcon :name="screen.icon" class="size-9" />
          </span>
          <div class="space-y-2">
            <h1 class="text-highlighted text-2xl font-semibold text-balance">{{ screen.title }}</h1>
            <p class="text-muted text-pretty">{{ screen.description }}</p>
          </div>
        </div>

        <template v-if="step === 'notifications'">
          <NotificationTypeList v-if="state" :types="TYPES" :selected="state.types" @toggle="toggle" />

          <UAlert
            v-if="!push.supported.value"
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
        </template>
      </div>

      <div v-if="screen" class="space-y-2 pb-[env(safe-area-inset-bottom)]">
        <UButton
          v-if="screen.action"
          :label="screen.action.label"
          :icon="screen.action.icon"
          size="lg"
          block
          :loading="leaving || push.busy.value"
          loading-auto
          @click="screen.action.run"
        />
        <UButton
          :label="screen.action ? screen.later : t('welcome.continue')"
          :color="screen.action ? 'neutral' : 'primary'"
          :variant="screen.action ? 'ghost' : 'solid'"
          size="lg"
          block
          :loading="!screen.action && leaving"
          :disabled="leaving || push.busy.value"
          @click="pass"
        />
        <p v-if="step === 'notifications'" class="text-muted text-center text-xs">{{ t('onboarding.settingsHint') }}</p>
      </div>
    </UContainer>
  </div>
</template>

<script setup lang="ts">
import type { NotificationType } from '~~/shared/utils/notification';

definePageMeta({ layout: false });
const t = useTranslate();
useHead({ title: () => t('onboarding.pageTitle') });

/** The two that are a matter of taste; the others are in the settings. */
const TYPES: NotificationType[] = ['evening_summary', 'visit'];

const toast = useToast();
const push = usePush();
const install = useInstall();
const { finish, postpone } = useOnboarding();
const offer = usePasskeyOffer();
const { state, toggle, save } = useNotificationPreferences();

const canEnable = computed(() => push.supported.value && push.permission.value !== 'denied' && !push.subscribed.value);

// One thing per screen, and only what this browser can do. The installation comes first: on iPhone, the notifications
// only exist in the installed application, where this page shows up again.
const STEPS = ['install', 'notifications', 'passkey'] as const;
type Step = (typeof STEPS)[number];
const wanted = (item: Step) => {
  if (item === 'install') return install.available.value;
  if (item === 'notifications') return !push.needsInstall.value;
  return offer.due.value;
};
const step = ref<Step>();
// Once every one of them has looked at the browser.
onMounted(() => (step.value = STEPS.find(wanted)));

type Screen = {
  icon?: string;
  title: string;
  description: string;
  later: string;
  /** Without one, the screen only has "Continue". */
  action?: { label: string; icon?: string; run: () => unknown };
};
const screen = computed<Screen | undefined>(() => {
  if (step.value === 'install') {
    const done = install.installed.value;
    return {
      title: t(done ? 'install.done' : 'install.title'),
      description: t(done ? 'install.doneHint' : 'install.description'),
      later: t('install.stay'),
      action: done
        ? undefined
        : { label: t(install.native.value ? 'install.action' : 'install.how'), run: install.install },
    };
  }
  if (step.value === 'notifications') {
    return {
      icon: 'i-ph-bell',
      title: t('onboarding.title'),
      description: t('onboarding.description'),
      later: t('onboarding.later'),
      action: canEnable.value
        ? { label: t('settings.notifications.enable'), icon: 'i-ph-bell', run: enable }
        : undefined,
    };
  }
  if (step.value === 'passkey') {
    return {
      icon: 'i-ph-fingerprint',
      title: t('settings.passkeys.offer.title'),
      description: t('settings.passkeys.offer.description'),
      later: t('settings.passkeys.offer.later'),
      action: { label: t('settings.passkeys.offer.create'), icon: 'i-ph-fingerprint', run: createPasskey },
    };
  }
  return undefined;
});

const leaving = ref(false);
const leave = async () => {
  leaving.value = true;
  try {
    await save();
    if (push.needsInstall.value) postpone();
    else await finish();
    await navigateTo('/', { replace: true });
  } catch {
    toast.add({ title: t('settings.rejected'), color: 'error' });
  } finally {
    leaving.value = false;
  }
};

const next = async () => {
  const following = STEPS.slice(STEPS.indexOf(step.value!) + 1).find(wanted);
  if (following) step.value = following;
  else await leave();
};

/** Goes on without it: what is put off here is not offered again by this browser. */
const pass = async () => {
  if (step.value === 'install' && !install.installed.value) install.later();
  if (step.value === 'notifications' && canEnable.value) push.later();
  if (step.value === 'passkey' && offer.due.value) offer.later();
  await next();
};

const enable = async () => {
  if (await push.enable()) await next();
};

const createPasskey = async () => {
  if (await offer.create()) await next();
};
</script>
