<template>
  <UDashboardPanel id="settings-notifications">
    <template #header>
      <AppNavbar :title="t('settings.notifications.title')" back="/settings" />
    </template>

    <template #body>
      <div class="w-full max-w-2xl space-y-8">
        <section class="space-y-3">
          <h2 class="text-highlighted font-medium">{{ t('settings.notifications.thisDevice') }}</h2>
          <UAlert
            v-if="push.ready.value && !push.supported.value"
            color="neutral"
            variant="subtle"
            :title="t('settings.notifications.unavailable')"
            :description="unavailableHint"
            :actions="
              push.needsInstall.value
                ? [{ label: t('install.how'), color: 'neutral', variant: 'outline', onClick: install.install }]
                : undefined
            "
          />
          <UAlert
            v-else-if="push.permission.value === 'denied'"
            color="warning"
            variant="subtle"
            :title="t('settings.notifications.denied')"
            :description="t('settings.notifications.deniedHint')"
          />
          <div v-else class="flex flex-wrap items-center gap-3">
            <UButton
              v-if="!push.subscribed.value"
              :label="t('settings.notifications.enable')"
              icon="i-ph-bell"
              :loading="push.busy.value"
              @click="ask"
            />
            <template v-else>
              <UBadge :label="t('settings.notifications.enabled')" color="success" variant="subtle" />
              <UButton
                :label="t('settings.notifications.sendTest')"
                color="neutral"
                variant="outline"
                loading-auto
                @click="test"
              />
              <UButton
                :label="t('settings.notifications.disable')"
                color="neutral"
                variant="ghost"
                :loading="push.busy.value"
                @click="push.unsubscribe"
              />
            </template>
          </div>
          <PermissionModal
            v-model:open="asking"
            icon="i-ph-bell"
            :title="t('permission.notifications.title')"
            :description="t('permission.notifications.description')"
            :action="t('settings.notifications.enable')"
            :loading="push.busy.value"
            @confirm="activate"
          />
        </section>

        <UAlert v-if="error" color="error" variant="subtle" :title="t('settings.notifications.loadFailed')" />
        <UForm v-else-if="state" :state="state" class="space-y-6" @submit="save">
          <section class="space-y-3">
            <h2 class="text-highlighted font-medium">{{ t('settings.notifications.whatToReceive') }}</h2>
            <NotificationTypeList :types="types" :selected="state.types" @toggle="toggle" />
          </section>

          <section class="space-y-3">
            <h2 class="text-highlighted font-medium">{{ t('settings.notifications.quietHours') }}</h2>
            <p class="text-muted text-sm">{{ t('settings.notifications.quietHint') }}</p>
            <div class="flex items-center gap-3">
              <UInput v-model="quietStart" type="time" class="w-32" />
              <span class="text-muted">{{ t('settings.notifications.to') }}</span>
              <UInput v-model="quietEnd" type="time" class="w-32" />
            </div>
          </section>

          <UButton type="submit" :label="t('common.save')" loading-auto />
        </UForm>

        <section v-if="isAdmin && settings" class="space-y-3">
          <h2 class="text-highlighted font-medium">{{ t('settings.notifications.service') }}</h2>
          <UFormField
            :label="t('settings.notifications.contact')"
            name="pushContact"
            :description="t('settings.notifications.contactHint')"
          >
            <UInput v-model="contact" class="w-full" :placeholder="t('settings.notifications.contactPlaceholder')" />
          </UFormField>
          <UButton
            :label="t('settings.notifications.saveContact')"
            color="neutral"
            variant="outline"
            loading-auto
            @click="saveContact"
          />
        </section>
      </div>
    </template>
  </UDashboardPanel>
</template>

<script setup lang="ts">
import { NOTIFICATION_TYPES, receivesType } from '~~/shared/utils/notification';

const t = useTranslate();
useHead({ title: () => `${t('settings.notifications.title')} · Oizo` });

const { settings, save: saveSettings } = useAppSettings();
const contact = ref('');
watchEffect(() => settings.value && (contact.value = settings.value.pushContact.replace(/^mailto:/, '')));
const saveContact = () => saveSettings({ pushContact: contact.value });

const toast = useToast();
const push = usePush();
const install = useInstall();
const { user, isAdmin } = useUserSession();
const unavailableHint = computed(() => {
  if (push.insecure.value) return t('onboarding.insecureHint');
  return t(push.needsInstall.value ? 'settings.notifications.unavailableHint' : 'onboarding.unsupportedHint');
});

const { state, error, toggle, save: savePreferences } = useNotificationPreferences();

const types = computed(() => NOTIFICATION_TYPES.filter(type => receivesType(type, user.value?.role)));

const toTime = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
const toMinutes = (time: string) => {
  const [hours = 0, minutes = 0] = time.split(':').map(Number);
  return hours * 60 + minutes;
};
const quietStart = computed({
  get: () => toTime(state.value?.quietStart ?? 0),
  set: value => state.value && (state.value.quietStart = toMinutes(value)),
});
const quietEnd = computed({
  get: () => toTime(state.value?.quietEnd ?? 0),
  set: value => state.value && (state.value.quietEnd = toMinutes(value)),
});

// What they bring is said before the system asks; once allowed, it asks nothing.
const asking = ref(false);
const activate = async () => {
  await push.enable();
  asking.value = false;
};
const ask = () => (push.permission.value === 'granted' ? activate() : (asking.value = true));

const test = async () => {
  try {
    await $fetch('/api/notifications/test', { method: 'POST' });
  } catch (failure) {
    toast.add({
      title: t('settings.notifications.testFailed'),
      description: (failure as { data?: { message?: string } }).data?.message,
      color: 'error',
    });
  }
};

const save = async () => {
  try {
    await savePreferences();
    toast.add({ title: t('settings.saved'), color: 'success' });
  } catch {
    toast.add({ title: t('settings.rejected'), color: 'error' });
  }
};
</script>
