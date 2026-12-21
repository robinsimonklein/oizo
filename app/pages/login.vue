<template>
  <AuthShell :heading="t('auth.welcomeBack')" :description="t('auth.signInDescription')">
    <UAuthForm
      :schema="schema"
      :fields="fields"
      :submit="{ label: t('auth.signIn'), block: true, size: 'xl', class: 'py-3' }"
      :loading="loading"
      @submit="onSubmit"
    >
      <template v-if="errorMessage" #validation>
        <UAlert color="error" variant="subtle" icon="i-ph-warning-circle" :title="errorMessage" />
      </template>
    </UAuthForm>
    <template v-if="passkeys.available.value">
      <USeparator :label="t('auth.or')" class="my-6" />
      <UButton
        :label="t('auth.signInWithPasskey')"
        icon="i-ph-fingerprint"
        color="neutral"
        variant="subtle"
        size="xl"
        block
        class="py-3"
        :loading="passkeyLoading"
        @click="signInWithPasskey"
      />
    </template>
    <template #footer>{{ t('auth.noAccount') }}</template>
  </AuthShell>
</template>

<script setup lang="ts">
import { z } from 'zod';
import type { AuthFormField, FormSubmitEvent } from '@nuxt/ui';

definePageMeta({ auth: 'guest', layout: false });
const t = useTranslate();
useHead({ title: () => `${t('auth.signInTitle')} · Oizo` });

const schema = computed(() =>
  z.object({
    username: z.string(t('auth.usernameRequired')).min(1, t('auth.usernameRequired')),
    password: z.string(t('auth.passwordRequired')).min(1, t('auth.passwordRequired')),
  }),
);

// Large, as is the button, for a thumb on a phone.
const fields = computed<AuthFormField[]>(() =>
  [
    {
      name: 'username',
      type: 'text',
      label: t('auth.username'),
      autocomplete: 'username',
      autocapitalize: 'none',
      autocorrect: 'off',
      spellcheck: false,
      required: true,
    },
    { name: 'password', type: 'password', label: t('auth.password'), autocomplete: 'current-password', required: true },
  ].map(field => ({ ...field, size: 'xl' })),
);

const { fetchSession } = useUserSession();
const { adopt } = useLocale();
const loading = ref(false);
const errorMessage = ref<string>();

const passkeys = usePasskeys();
const passkeyLoading = ref(false);

const enter = async () => {
  await fetchSession();
  await adopt();
  await navigateTo('/', { replace: true });
};

const offer = usePasskeyOffer();

const enterWithPasskey = async () => {
  await fetchSession();
  offer.signedInWithPasskey();
  await adopt();
  await navigateTo('/', { replace: true });
};

const signInWithPasskey = async () => {
  passkeyLoading.value = true;
  errorMessage.value = undefined;

  const { error } = await authClient.signIn.passkey();
  if (error) {
    if (!isPasskeyDismissed(error)) errorMessage.value = authErrorMessage(t, error);
    passkeyLoading.value = false;
    return;
  }
  await enterWithPasskey();
};

const onSubmit = async (event: FormSubmitEvent<{ username: string; password: string }>) => {
  loading.value = true;
  errorMessage.value = undefined;

  const { error } = await authClient.signIn.username(event.data);
  if (error) {
    errorMessage.value = authErrorMessage(t, error);
    loading.value = false;
    return;
  }

  // The password was typed: the moment to offer a passkey, once in the application.
  offer.pending.value = true;
  await enter();
};
</script>
