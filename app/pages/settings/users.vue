<template>
  <UDashboardPanel id="users">
    <template #header>
      <AppNavbar :title="t('settings.users.title')" back="/settings">
        <UButton :label="t('common.add')" icon="i-ph-user-plus" @click="openCreate" />
      </AppNavbar>
    </template>

    <template #body>
      <div class="w-full max-w-2xl">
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
                @click="openReset(account)"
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
      </div>

      <UModal v-model:open="createOpen" :title="t('settings.users.new')">
        <template #body>
          <UForm :schema="newAccountSchema" :state="created" class="space-y-4" @submit="create">
            <UFormField :label="t('auth.username')" name="username">
              <UInput
                v-model="created.username"
                autocomplete="off"
                autocapitalize="none"
                autocorrect="off"
                :spellcheck="false"
                class="w-full"
              />
            </UFormField>
            <UFormField :label="t('auth.password')" name="password">
              <UInput v-model="created.password" type="password" autocomplete="new-password" class="w-full" />
            </UFormField>
            <UFormField :label="t('auth.confirmPassword')" name="passwordConfirm">
              <UInput v-model="created.passwordConfirm" type="password" autocomplete="new-password" class="w-full" />
            </UFormField>
            <UFormField :label="t('settings.users.role')" name="role">
              <RoleSelect v-model="createdRole" class="w-full" />
            </UFormField>
            <UButton type="submit" :label="t('settings.users.create')" block loading-auto />
          </UForm>
        </template>
      </UModal>

      <UModal v-model:open="resetOpen" :title="t('settings.users.newPasswordFor', { name: resetting?.name })">
        <template #body>
          <UForm :schema="resetSchema" :state="reset" class="space-y-4" @submit="resetPassword">
            <UFormField :label="t('auth.password')" name="password">
              <UInput v-model="reset.password" type="password" autocomplete="new-password" class="w-full" />
            </UFormField>
            <UButton type="submit" :label="t('settings.users.reset')" block loading-auto />
          </UForm>
        </template>
      </UModal>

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
import { z } from 'zod';

definePageMeta({ auth: 'admin' });
const t = useTranslate();
useHead({ title: () => `${t('settings.users.title')} · Oizo` });

const newAccountSchema = computed(() => accountSchemas(t).newAccountSchema);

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

const createOpen = ref(false);
const created = reactive({ username: '', password: '', passwordConfirm: '' });
const createdRole = ref<Role>(DEFAULT_ROLE);

const openCreate = () => {
  Object.assign(created, { username: '', password: '', passwordConfirm: '' });
  createdRole.value = DEFAULT_ROLE;
  createOpen.value = true;
};

const create = async () => {
  const { error } = await authClient.admin.createUser({
    email: placeholderEmail(),
    name: created.username,
    password: created.password,
    role: createdRole.value,
    data: { username: created.username },
  });
  if (error) return showError(error);
  createOpen.value = false;
  await refresh();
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
    const data = (failure as { data?: { message?: string } }).data;
    toast.add({ title: data?.message ?? t('common.error'), color: 'error' });
  } finally {
    // The list says what the server kept.
    await refresh();
    changingRole.value = undefined;
  }
};

const resetting = ref<Account>();
const resetOpen = ref(false);
const reset = reactive({ password: '' });
const resetSchema = computed(() => z.object({ password: accountSchemas(t).passwordSchema }));

const openReset = (account: Account) => {
  resetting.value = account;
  reset.password = '';
  resetOpen.value = true;
};

const resetPassword = async () => {
  const userId = resetting.value!.id;
  const { error } = await authClient.admin.setUserPassword({ userId, newPassword: reset.password });
  if (error) return showError(error);
  // The old password may have leaked: sessions opened with it are closed.
  const { error: revokeError } = await authClient.admin.revokeUserSessions({ userId });
  if (revokeError) return showError(revokeError);
  resetOpen.value = false;
  toast.add({ title: t('settings.users.resetDone'), color: 'success' });
};

const removing = ref<Account>();

const remove = async () => {
  const { error } = await authClient.admin.removeUser({ userId: removing.value!.id });
  if (error) return showError(error);
  removing.value = undefined;
  await refresh();
};
</script>
