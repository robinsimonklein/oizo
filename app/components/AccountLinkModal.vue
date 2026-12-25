<template>
  <!-- The link is shown once: a tap next to the window must not lose it. -->
  <UModal v-model:open="open" :title="title" :description="description" :dismissible="!link">
    <template #body>
      <div v-if="link" class="space-y-4">
        <!-- Dark on light in both themes: not every camera reads a code the other way round. -->
        <!-- eslint-disable vue/no-v-html -- drawn here, from the address alone -->
        <div
          role="img"
          :aria-label="t('settings.users.qr')"
          class="mx-auto w-52 rounded-lg bg-white p-2 [&>svg]:block [&>svg]:w-full"
          v-html="qrCode"
        />
        <!-- eslint-enable vue/no-v-html -->
        <UInput :model-value="link.url" readonly class="w-full" :aria-label="t('settings.users.ready')" />
        <div class="flex gap-2">
          <UButton
            v-if="canSend"
            :label="t('settings.users.send')"
            icon="i-ph-export"
            size="lg"
            block
            class="flex-1"
            @click="send"
          />
          <UButton
            :label="copied ? t('share.copied') : t('share.copy')"
            :icon="copied ? 'i-ph-check' : 'i-ph-copy'"
            :color="canSend ? 'neutral' : 'primary'"
            :variant="canSend ? 'subtle' : 'solid'"
            size="lg"
            block
            class="flex-1"
            @click="copy(link.url)"
          />
        </div>
        <UButton :label="t('settings.users.done')" color="neutral" variant="ghost" size="lg" block @click="close" />
      </div>

      <UForm v-else :state="form" class="space-y-4" @submit="create">
        <template v-if="target.kind === 'invitation'">
          <UFormField :label="t('settings.users.label')" :hint="t('settings.users.labelHint')" name="label">
            <UInput
              v-model="form.label"
              :placeholder="t('settings.users.labelPlaceholder')"
              :maxlength="LINK_LABEL_MAX_LENGTH"
              autocomplete="off"
              class="w-full"
            />
          </UFormField>
          <URadioGroup v-model="form.role" :legend="t('settings.users.role')" :items="roles" variant="table" />
        </template>
        <UButton type="submit" :label="t('settings.users.createLink')" icon="i-ph-link" size="lg" block loading-auto />
      </UForm>
    </template>
  </UModal>
</template>

<script setup lang="ts">
import { renderSVG } from 'uqr';

/** Creates an invitation or a password reset link, then hands it over: sent, copied or scanned. */
const props = defineProps<{ target: AccountLinkTarget }>();
const emit = defineEmits<{ created: [] }>();
const open = defineModel<boolean>('open', { required: true });

const t = useTranslate();
const toast = useToast();

const link = ref<NewAccountLink>();
const form = reactive({ label: '', role: 'user' as AccountRole });
watch(open, value => {
  if (!value) return;
  link.value = undefined;
  Object.assign(form, { label: '', role: 'user' });
});

const roles = computed(() =>
  ACCOUNT_ROLES.map(role => ({
    value: role,
    label: t(`settings.users.roles.${role}`),
    description: t(`settings.users.roleHints.${role}`),
  })),
);

const name = computed(() => (props.target.kind === 'password_reset' ? props.target.account.name : ''));
const title = computed(() => {
  if (link.value) return t('settings.users.ready');
  return name.value ? t('settings.users.resetTitle', { name: name.value }) : t('settings.users.inviteTitle');
});
const description = computed(() => {
  if (name.value) return t(link.value ? 'settings.users.readyReset' : 'settings.users.resetHint', { name: name.value });
  return t(link.value ? 'settings.users.readyInvitation' : 'settings.users.inviteHint');
});

const create = async () => {
  const { target } = props;
  const body: AccountLinkForm =
    target.kind === 'invitation' ? { kind: target.kind, ...form } : { kind: target.kind, userId: target.account.id };
  try {
    link.value = await $fetch<NewAccountLink>('/api/account-links', { method: 'POST', body });
    emit('created');
  } catch (failure) {
    toast.add({ title: errorText(failure) ?? t('common.error'), color: 'error' });
  }
};

const qrCode = computed(() => (link.value ? renderSVG(link.value.url, { border: 2 }) : ''));

const { copy, copied } = useClipboard({ legacy: true });
// Known in the browser only: the button appears once the page is there.
const canSend = ref(false);
onMounted(() => (canSend.value = typeof navigator.share === 'function'));
const send = () => navigator.share({ url: link.value!.url }).catch(() => {});

const close = () => (open.value = false);
</script>
