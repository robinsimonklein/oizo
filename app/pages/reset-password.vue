<template>
  <AuthShell
    :heading="t('resetPassword.title')"
    :description="link && status === 'ready' ? t('resetPassword.description', { name: link.username }) : ''"
  >
    <AccountLinkProblem v-if="status !== 'ready'" :status="status" @retry="check" />
    <UAuthForm
      v-else
      :schema="schema"
      :fields="fields"
      :submit="{ label: t('resetPassword.submit'), block: true, size: 'xl', class: 'py-3' }"
      :loading="loading"
      @submit="onSubmit"
    >
      <template v-if="errorMessage" #validation>
        <UAlert color="error" variant="subtle" icon="i-ph-warning-circle" :title="errorMessage" />
      </template>
    </UAuthForm>
  </AuthShell>
</template>

<script setup lang="ts">
import type { FormSubmitEvent } from '@nuxt/ui';

definePageMeta({ auth: false, layout: false });
const t = useTranslate();
useHead({ title: () => `${t('resetPassword.pageTitle')} · Oizo` });

const { status, link, loading, errorMessage, check, submit } = useAccountLink('password_reset');

const schema = computed(() => accountSchemas(t).newPasswordSchema);
const fields = computed(() => resetPasswordFields(t, link.value?.username ?? ''));

const onSubmit = ({ data: { password } }: FormSubmitEvent<{ password: string }>) =>
  submit(password, async token => {
    const body = { token, password };
    return (await $fetch<{ username: string }>('/api/account-links/reset', { method: 'POST', body })).username;
  });
</script>
