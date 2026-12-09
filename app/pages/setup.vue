<template>
  <UContainer class="flex min-h-dvh max-w-sm flex-col justify-center py-12">
    <div class="mb-3 flex justify-end">
      <LocaleSwitcher size="sm" />
    </div>
    <UPageCard>
      <UAuthForm
        :schema="schema"
        :fields="fields"
        :title="t('setup.title')"
        :description="t('setup.description')"
        :submit="{ label: t('setup.submit'), block: true }"
        :loading="loading"
        @submit="onSubmit"
      >
        <template v-if="errorMessage" #validation>
          <UAlert color="error" variant="subtle" icon="i-lucide-circle-alert" :title="errorMessage" />
        </template>
      </UAuthForm>
    </UPageCard>
  </UContainer>
</template>

<script setup lang="ts">
import type { AuthFormField, FormSubmitEvent } from '@nuxt/ui';
definePageMeta({ auth: 'setup', layout: false });
const t = useTranslate();
const { locale } = useI18n();
useHead({ title: () => `${t('setup.pageTitle')} · Oizo` });

const schema = computed(() => accountSchemas(t).newAccountSchema);

const fields = computed<AuthFormField[]>(() => [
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
  { name: 'password', type: 'password', label: t('auth.password'), autocomplete: 'new-password', required: true },
  {
    name: 'passwordConfirm',
    type: 'password',
    label: t('auth.confirmPassword'),
    autocomplete: 'new-password',
    required: true,
  },
]);

const { fetchSession } = useUserSession();
const { remember } = useLocale();
const loading = ref(false);
const errorMessage = ref<string>();

const onSubmit = async (event: FormSubmitEvent<{ username: string; password: string; passwordConfirm: string }>) => {
  loading.value = true;
  errorMessage.value = undefined;

  const { username, password } = event.data;
  try {
    await $fetch('/api/setup', { method: 'POST', body: { username, password } });
  } catch {
    errorMessage.value = t('setup.failed');
    loading.value = false;
    return;
  }

  const { error } = await authClient.signIn.username({ username, password });
  if (error) return navigateTo('/login');

  await fetchSession();
  await remember(locale.value as Locale);
  // Account created, the wizard goes on with Frigate and the sites.
  await navigateTo('/welcome', { replace: true });
};
</script>
