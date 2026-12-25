<template>
  <UDashboardPanel id="users">
    <template #header>
      <AppNavbar :title="t('settings.users.title')" back="/settings">
        <UButton :label="t('settings.users.invite')" icon="i-ph-user-plus" @click="openLink({ kind: 'invitation' })" />
      </AppNavbar>
    </template>

    <template #body>
      <div class="w-full max-w-2xl space-y-6">
        <UAlert v-if="error" color="error" variant="subtle" :title="t('settings.users.loadFailed')" />

        <ul v-else class="divide-default border-default divide-y rounded-lg border">
          <li v-for="account in users" :key="account.id" class="flex items-center gap-3 px-4 py-3">
            <span class="text-highlighted grow">{{ account.name }}</span>
            <!-- Another administrator changes one's own role: there is always one left. -->
            <UBadge v-if="account.id === user?.id" :label="t(`roles.${roleOf(account.role)}.label`)" variant="subtle" />
            <template v-else>
              <RoleSelect
                :model-value="roleOf(account.role)"
                :aria-label="t('settings.users.roleOf', { name: account.name })"
                :disabled="changingRole !== undefined"
                :loading="changingRole === account.id"
                size="sm"
                class="w-40 shrink-0"
                @update:model-value="role => changeRole(account, role)"
              />
              <UButton
                icon="i-ph-key"
                color="neutral"
                variant="ghost"
                :aria-label="t('settings.users.resetFor', { name: account.name })"
                @click="openLink({ kind: 'password_reset', account })"
              />
              <UButton
                icon="i-ph-trash"
                color="error"
                variant="ghost"
                :aria-label="t('settings.users.deleteAccount', { name: account.name })"
                @click="removing = account"
              />
            </template>
          </li>
        </ul>

        <section v-if="links.length" class="space-y-2">
          <h2 class="text-muted text-sm font-medium">{{ t('settings.users.pending') }}</h2>
          <ul class="divide-default border-default divide-y rounded-lg border">
            <li v-for="link in links" :key="link.id" class="flex items-center gap-3 px-4 py-3">
              <div class="min-w-0 grow">
                <p class="text-highlighted truncate">{{ linkName(link) }}</p>
                <p class="text-muted text-sm">
                  <template v-if="link.role">{{ t(`roles.${link.role}.label`) }} · </template>
                  {{ t('settings.users.expires', { date: formatShortDay(link.expiresAt) }) }}
                </p>
              </div>
              <UButton
                icon="i-ph-link-break"
                color="error"
                variant="ghost"
                :aria-label="t('settings.users.cancelLink', { name: linkName(link) })"
                loading-auto
                @click="cancelLink(link)"
              />
            </li>
          </ul>
        </section>
      </div>

      <AccountLinkModal v-model:open="linkOpen" :target="linkTarget" @created="refreshLinks()" />

      <UModal
        :open="!!removing"
        :title="t('settings.users.deleteTitle', { name: removing?.name })"
        :description="t('settings.users.deleteHint')"
        @update:open="removing = undefined"
      >
        <template #footer>
          <UButton :label="t('common.cancel')" color="neutral" variant="ghost" @click="removing = undefined" />
          <UButton :label="t('common.delete')" color="error" loading-auto @click="remove" />
        </template>
      </UModal>
    </template>
  </UDashboardPanel>
</template>

<script setup lang="ts">
definePageMeta({ auth: 'admin' });
const t = useTranslate();
useHead({ title: () => `${t('settings.users.title')} · Oizo` });

type Account = { id: string; name: string };

const { user } = useUserSession();
const toast = useToast();

const {
  data: users,
  error,
  refresh,
} = await useAsyncData(
  'admin:users',
  async () => {
    const { data, error } = await authClient.admin.listUsers({ query: { sortBy: 'createdAt', limit: 100 } });
    if (error) throw createError({ statusCode: error.status, message: error.message });
    return data.users;
  },
  // Call to the better-auth client: in the browser, with its cookies.
  { server: false, default: () => [] },
);

const showError = (failure: { code?: string; status?: number }) =>
  toast.add({ title: authErrorMessage(t, failure), color: 'error' });

const { formatShortDay } = useFormat();
// Invitations and password resets waiting to be used.
const { data: links, refresh: refreshLinks } = useFetch<AccountLink[]>('/api/account-links', { default: () => [] });

const linkOpen = ref(false);
const linkTarget = ref<AccountLinkTarget>({ kind: 'invitation' });
const openLink = (target: AccountLinkTarget) => {
  linkTarget.value = target;
  linkOpen.value = true;
};

const linkName = (link: AccountLink) => {
  if (link.kind === 'invitation') {
    return link.label ? t('settings.users.invitationFor', { name: link.label }) : t('settings.users.invitation');
  }
  const name = users.value.find(account => account.id === link.userId)?.name ?? '…';
  return t('settings.users.resetPending', { name });
};

const cancelLink = async (link: AccountLink) => {
  try {
    await $fetch(`/api/account-links/${link.id}`, { method: 'DELETE' });
    toast.add({ title: t('settings.users.linkCancelled'), color: 'success' });
  } catch (failure) {
    toast.add({ title: errorText(failure) ?? t('common.error'), color: 'error' });
  }
  // Used or cancelled meanwhile: the accounts may have changed too.
  await Promise.all([refreshLinks(), refresh()]);
};

const changingRole = ref<string>();
const changeRole = async (account: Account, role: Role) => {
  changingRole.value = account.id;
  try {
    await $fetch(`/api/users/${account.id}/role`, { method: 'PUT', body: { role } });
    toast.add({
      title: t('settings.users.roleChanged', { name: account.name, role: t(`roles.${role}.label`) }),
      color: 'success',
    });
  } catch (failure) {
    toast.add({ title: errorText(failure) ?? t('common.error'), color: 'error' });
  } finally {
    // The list says what the server kept.
    await refresh();
    changingRole.value = undefined;
  }
};

const removing = ref<Account>();

const remove = async () => {
  const { error } = await authClient.admin.removeUser({ userId: removing.value!.id });
  if (error) return showError(error);
  removing.value = undefined;
  // Its links went with it.
  await Promise.all([refresh(), refreshLinks()]);
};
</script>
