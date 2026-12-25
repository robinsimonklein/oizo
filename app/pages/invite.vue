<template>
  <AuthShell :heading="t('invite.title')" :description="status === 'ready' ? t('invite.description') : ''">
    <AccountLinkProblem v-if="status !== 'ready'" :status="status" @retry="check" />
    <div v-else-if="user" class="space-y-6">
      <UAlert
        color="neutral"
        variant="subtle"
        icon="i-ph-user"
        :title="t('invite.signedIn', { name: user.name })"
        :description="t('invite.signedInHint')"
      />
      <UButton to="/" :label="t('invite.home')" size="xl" block class="py-3" />
      <UButton
        :label="t('invite.signOut')"
        color="neutral"
        variant="ghost"
        size="xl"
        block
        class="py-3"
        loading-auto
        @click="signOutHere"
      />
    </div>
    <template v-else>
      <UAlert
        v-if="inAppBrowser"
        class="mb-6"
        color="warning"
        variant="subtle"
        icon="i-ph-browser"
        :title="t('invite.inApp', { browser: inAppBrowser })"
      />
      <div v-if="link?.role" class="bg-elevated mb-6 rounded-lg px-4 py-3 text-sm">
        <p class="text-highlighted font-medium">{{ t(`roles.${link.role}.label`) }}</p>
        <p class="text-muted">{{ t(`roles.${link.role}.description`) }}</p>
      </div>
      <UAuthForm
        :schema="schema"
        :fields="fields"
        :submit="{ label: t('invite.submit'), block: true, size: 'xl', class: 'py-3' }"
        :loading="loading"
        @submit="onSubmit"
      >
        <template v-if="errorMessage" #validation>
          <UAlert color="error" variant="subtle" icon="i-ph-warning-circle" :title="errorMessage" />
        </template>
      </UAuthForm>
    </template>
  </AuthShell>
</template>

<script setup lang="ts">
import type { FormSubmitEvent } from '@nuxt/ui';

definePageMeta({ auth: false, layout: false });
const t = useTranslate();
useHead({ title: () => `${t('invite.pageTitle')} · Oizo` });

const { status, link, loading, errorMessage, check, submit } = useAccountLink('invitation');

const schema = computed(() => accountSchemas(t).newAccountSchema);
const fields = computed(() => newAccountFields(t));

const onSubmit = ({ data: { username, password } }: FormSubmitEvent<{ username: string; password: string }>) =>
  submit(password, async token => {
    await $fetch('/api/account-links/accept', { method: 'POST', body: { token, username, password } });
    return username;
  });

// Opened by someone who already has an account, the administrator trying their own link for one: it is not used up.
// While the account is being created, the session that opens is the new one.
const { user: sessionUser, fetchSession } = useUserSession();
const user = computed(() => (loading.value ? null : sessionUser.value));
const signOutHere = async () => {
  await authClient.signOut();
  await fetchSession();
};

// The browser of another application cannot install Oizo, and the account would be signed in there only.
const inAppBrowser = computed(() => {
  const guide = installGuide(navigator.userAgent, navigator.maxTouchPoints);
  if (!guide?.endsWith('in-app')) return;
  return guide === 'ios-in-app' ? 'Safari' : 'Chrome';
});
</script>
