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
            v-if="!push.supported.value"
            color="neutral"
            variant="subtle"
            :title="t('settings.notifications.unavailable')"
            :description="t('settings.notifications.unavailableHint')"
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
              icon="i-lucide-bell"
              :loading="push.busy.value"
              @click="activate"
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
        </section>

        <UAlert v-if="error" color="error" variant="subtle" :title="t('settings.notifications.loadFailed')" />
        <UForm v-else-if="state" :state="state" class="space-y-6" @submit="save">
          <section class="space-y-3">
            <h2 class="text-highlighted font-medium">{{ t('settings.notifications.whatToReceive') }}</h2>
            <ul class="divide-default border-default divide-y rounded-lg border">
              <li v-for="type in types" :key="type" class="flex items-center gap-3 px-4 py-3">
                <div class="grow">
                  <p class="text-highlighted text-sm">{{ t(`notifications.types.${type}.label`) }}</p>
                  <p class="text-muted text-xs">{{ t(`notifications.types.${type}.description`) }}</p>
                </div>
                <USwitch :model-value="state.types.includes(type)" @update:model-value="toggle(type, $event)" />
              </li>
            </ul>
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
import { NOTIFICATION_TYPES, type NotificationPreference, type NotificationType } from '~~/shared/utils/notification';

const t = useTranslate();
useHead({ title: () => `${t('settings.notifications.title')} · Oizo` });

const { settings, save: saveSettings } = useAppSettings();
const contact = ref('');
watchEffect(() => settings.value && (contact.value = settings.value.pushContact.replace(/^mailto:/, '')));
const saveContact = () => saveSettings({ pushContact: contact.value });

const toast = useToast();
const push = usePush();
const { isAdmin } = useUserSession();

const { data: preference, error } = useFetch<NotificationPreference>('/api/notifications/preferences', {
  key: 'notification-preferences',
});

const types = computed(() => NOTIFICATION_TYPES.filter(type => type !== 'health' || isAdmin.value));

const state = ref<NotificationPreference>();
watch(preference, value => value && (state.value = { ...value, types: [...value.types] }), { immediate: true });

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

const toggle = (type: NotificationType, on: boolean | 'indeterminate') => {
  if (!state.value) return;
  const others = state.value.types.filter(item => item !== type);
  state.value.types = on === true ? [...others, type] : others;
};

const activate = async () => {
  try {
    if (await push.subscribe()) toast.add({ title: t('settings.notifications.activated'), color: 'success' });
  } catch {
    toast.add({ title: t('settings.notifications.activationFailed'), color: 'error' });
  }
};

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
  if (!state.value) return;
  try {
    // The browser's time zone is used to place the quiet hours.
    await $fetch('/api/notifications/preferences', {
      method: 'PUT',
      body: { ...state.value, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone },
    });
    toast.add({ title: t('settings.saved'), color: 'success' });
  } catch {
    toast.add({ title: t('settings.rejected'), color: 'error' });
  }
};
</script>
