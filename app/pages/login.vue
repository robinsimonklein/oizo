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

const onSubmit = async (event: FormSubmitEvent<{ username: string; password: string }>) => {
  loading.value = true;
  errorMessage.value = undefined;

  const { error } = await authClient.signIn.username(event.data);
  if (error) {
    errorMessage.value = authErrorMessage(t, error);
    loading.value = false;
    return;
  }

  await fetchSession();
  await adopt();
  await navigateTo('/', { replace: true });
};
</script>
