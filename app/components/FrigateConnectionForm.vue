<template>
  <UForm :schema="schema" :state="state" class="space-y-6" @submit="submit">
    <fieldset class="space-y-4">
      <legend class="text-highlighted mb-2 text-sm font-medium">Frigate</legend>
      <UFormField :label="t('frigate.address')" name="frigateUrl" :description="t('frigate.addressHint')">
        <div class="flex gap-2">
          <UInput v-model="state.frigateUrl" placeholder="http://192.168.1.20:5000" class="grow" autocomplete="off" />
          <UButton
            :label="t('frigate.test')"
            color="neutral"
            variant="outline"
            :disabled="!state.frigateUrl"
            loading-auto
            @click="testFrigate"
          />
        </div>
      </UFormField>
      <UFormField
        name="frigateReadOnly"
        :description="locked ? t('frigate.readOnlyLocked') : t('frigate.readOnlyHint')"
      >
        <USwitch v-model="state.frigateReadOnly" :label="t('frigate.readOnly')" :disabled="locked" />
      </UFormField>
      <UAlert
        v-if="frigateCheck"
        :color="frigateCheck.ok ? 'success' : 'error'"
        variant="subtle"
        :icon="frigateCheck.ok ? 'i-lucide-circle-check' : 'i-lucide-circle-alert'"
        :title="frigateCheck.ok ? t('frigate.responds', { version: frigateCheck.version ?? '' }) : frigateCheck.error"
        :description="frigateCheck.ok ? camerasLabel(frigateCheck.cameras) : undefined"
      />
    </fieldset>

    <fieldset class="space-y-4">
      <legend class="text-highlighted mb-2 text-sm font-medium">{{ t('frigate.broker') }}</legend>
      <UFormField :label="t('frigate.brokerAddress')" name="mqttUrl" :description="t('frigate.brokerHint')">
        <UInput v-model="state.mqttUrl" placeholder="mqtt://192.168.1.20:1883" class="w-full" autocomplete="off" />
      </UFormField>
      <div class="grid gap-4 sm:grid-cols-2">
        <UFormField :label="t('frigate.user')" name="mqttUsername">
          <UInput v-model="state.mqttUsername" class="w-full" autocomplete="off" />
        </UFormField>
        <UFormField
          :label="t('frigate.password')"
          name="mqttPassword"
          :description="passwordSet && !keepsPassword ? t('frigate.passwordForNewBroker') : undefined"
        >
          <UInput
            v-model="state.mqttPassword"
            type="password"
            :placeholder="keepsPassword ? t('frigate.unchanged') : ''"
            class="w-full"
            autocomplete="new-password"
          />
        </UFormField>
      </div>
      <UFormField :label="t('frigate.topicPrefix')" name="mqttTopicPrefix" :description="t('frigate.topicPrefixHint')">
        <UInput v-model="state.mqttTopicPrefix" class="w-full" autocomplete="off" />
      </UFormField>
      <div class="flex flex-wrap items-center gap-3">
        <UButton
          :label="t('frigate.testBroker')"
          color="neutral"
          variant="outline"
          :disabled="!state.mqttUrl"
          loading-auto
          @click="testBroker"
        />
        <span v-if="brokerCheck" class="text-sm" :class="brokerCheck.ok ? 'text-success' : 'text-error'">
          {{ brokerCheck.ok ? t('frigate.connected') : brokerCheck.error }}
        </span>
      </div>
    </fieldset>

    <!-- With secondary actions (the wizard), the submit button goes to the right, after them. -->
    <div :class="['flex items-center gap-2', $slots.secondary && 'justify-end']">
      <slot name="secondary" />
      <UButton type="submit" :label="submitLabel ?? t('common.save')" loading-auto />
    </div>
  </UForm>
</template>

<script setup lang="ts">
const props = defineProps<{ settings: PublicSettings; submitLabel?: string }>();
const emit = defineEmits<{ saved: [] }>();

const t = useTranslate();
const { save } = useAppSettings();
const { refresh: refreshInstance } = useInstance();

const schema = computed(() =>
  settingsSchemas(t).fields.pick({ frigateUrl: true, mqttUrl: true, mqttTopicPrefix: true }),
);

const state = reactive({
  frigateUrl: props.settings.frigateUrl,
  mqttUrl: props.settings.mqttUrl,
  mqttUsername: props.settings.mqttUsername,
  mqttPassword: '',
  mqttTopicPrefix: props.settings.mqttTopicPrefix,
  frigateReadOnly: props.settings.frigateReadOnly,
});
const locked = computed(() => props.settings.frigateReadOnlyLocked);
const passwordSet = computed(() => props.settings.mqttPasswordSet);
// The saved password is only kept, and used, for the broker it was saved for.
const keepsPassword = computed(() => passwordSet.value && sameBroker(state.mqttUrl, props.settings.mqttUrl));

const frigateCheck = ref<FrigateCheck>();
const brokerCheck = ref<{ ok: boolean; error?: string }>();

const camerasLabel = (cameras: string[]) =>
  cameras.length ? t('frigate.cameras', { list: cameras.join(', ') }) : t('frigate.noActiveCamera');

const testFrigate = async () => {
  frigateCheck.value = await $fetch<FrigateCheck>('/api/settings/test-frigate', {
    method: 'POST',
    body: { frigateUrl: state.frigateUrl },
  });
};

// A blank password keeps the saved one, on the same broker.
const password = () => (state.mqttPassword || !keepsPassword.value ? state.mqttPassword : undefined);

const testBroker = async () => {
  brokerCheck.value = await $fetch('/api/settings/test-mqtt', {
    method: 'POST',
    body: { mqttUrl: state.mqttUrl, mqttUsername: state.mqttUsername, mqttPassword: password() },
  });
};

const submit = async () => {
  const saved = await save({ ...state, mqttPassword: password() });
  if (saved) {
    state.mqttPassword = '';
    await refreshInstance();
    emit('saved');
  }
};
</script>
