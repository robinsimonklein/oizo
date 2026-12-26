<template>
  <ResponsiveModal
    v-model:open="open"
    :title="t('account.changePassword')"
    :description="t('account.changePasswordHint')"
  >
    <template #body>
      <UForm :schema="schema" :state="state" class="space-y-4" @submit="onSubmit">
        <UFormField :label="t('account.currentPassword')" name="currentPassword">
          <UInput v-model="state.currentPassword" type="password" autocomplete="current-password" class="w-full" />
        </UFormField>
        <UFormField :label="t('account.newPassword')" name="newPassword">
          <UInput v-model="state.newPassword" type="password" autocomplete="new-password" class="w-full" />
        </UFormField>
        <UButton type="submit" :label="t('account.change')" block loading-auto />
      </UForm>
    </template>
  </ResponsiveModal>
</template>

<script setup lang="ts">
import { z } from 'zod';

const open = defineModel<boolean>('open', { required: true });
const t = useTranslate();
const toast = useToast();

const schema = computed(() => {
  const { passwordSchema } = accountSchemas(t);
  return z.object({ currentPassword: z.string().min(1, t('validation.required')), newPassword: passwordSchema });
});
const state = reactive({ currentPassword: '', newPassword: '' });

watch(open, () => Object.assign(state, { currentPassword: '', newPassword: '' }));

const onSubmit = async () => {
  const { error } = await authClient.changePassword({ ...state, revokeOtherSessions: true });
  if (error) {
    toast.add({ title: authErrorMessage(t, error), color: 'error' });
    return;
  }
  open.value = false;
  toast.add({ title: t('account.passwordChanged'), color: 'success' });
  // Every session was replaced, and this device's notifications with them.
  await syncPushSubscription();
};
</script>
