<template>
  <UDashboardPanel id="settings-passkeys">
    <template #header>
      <AppNavbar :title="t('settings.passkeys.title')" back="/settings">
        <UButton v-if="available" :label="t('common.add')" icon="i-ph-plus" @click="openAdd" />
      </AppNavbar>
    </template>

    <template #body>
      <div class="w-full max-w-2xl space-y-4">
        <p class="text-muted text-sm">{{ t('settings.passkeys.hint') }}</p>

        <UAlert
          v-if="mounted && !available"
          color="neutral"
          variant="subtle"
          :title="t('settings.passkeys.unavailable')"
          :description="t('settings.passkeys.unavailableHint')"
        />
        <UAlert v-if="error" color="error" variant="subtle" :title="t('settings.passkeys.loadFailed')" />
        <p v-else-if="status === 'success' && !passkeys.length" class="text-muted text-sm">
          {{ t('settings.passkeys.empty') }}
        </p>

        <ul v-else-if="passkeys.length" class="divide-default border-default divide-y rounded-lg border">
          <li v-for="passkey in passkeys" :key="passkey.id" class="flex items-center gap-3 px-4 py-3">
            <UIcon name="i-ph-fingerprint" class="text-muted size-5.5 shrink-0" />
            <div class="min-w-0 grow">
              <p class="text-highlighted truncate">{{ nameOf(passkey) }}</p>
              <p v-if="passkey.createdAt" class="text-muted text-sm">
                {{ t('settings.passkeys.addedOn', { date: formatShortDay(passkey.createdAt) }) }}
              </p>
            </div>
            <UButton
              icon="i-ph-pencil-simple"
              color="neutral"
              variant="ghost"
              :aria-label="t('settings.passkeys.rename', { name: nameOf(passkey) })"
              @click="openRename(passkey)"
            />
            <UButton
              icon="i-ph-trash"
              color="error"
              variant="ghost"
              :aria-label="t('settings.passkeys.delete', { name: nameOf(passkey) })"
              @click="removing = passkey"
            />
          </li>
        </ul>
      </div>

      <UModal v-model:open="addOpen" :title="t('settings.passkeys.add')">
        <template #body>
          <UForm :schema="nameSchema" :state="added" class="space-y-4" @submit="add">
            <UFormField :label="t('settings.passkeys.name')" name="name" :help="t('settings.passkeys.nameHint')">
              <UInput v-model="added.name" autocomplete="off" class="w-full" />
            </UFormField>
            <UButton type="submit" :label="t('common.add')" block loading-auto />
          </UForm>
        </template>
      </UModal>

      <UModal v-model:open="renameOpen" :title="t('settings.passkeys.renameTitle')">
        <template #body>
          <UForm :schema="nameSchema" :state="renamed" class="space-y-4" @submit="rename">
            <UFormField :label="t('settings.passkeys.name')" name="name">
              <UInput v-model="renamed.name" autocomplete="off" class="w-full" />
            </UFormField>
            <UButton type="submit" :label="t('common.save')" block loading-auto />
          </UForm>
        </template>
      </UModal>

      <UModal
        :open="!!removing"
        :title="t('settings.passkeys.deleteTitle', { name: removing && nameOf(removing) })"
        :description="t('settings.passkeys.deleteHint')"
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

const t = useTranslate();
useHead({ title: () => `${t('settings.passkeys.title')} · Oizo` });

type Passkey = typeof authClient.$Infer.Passkey;

const NAME_MAX_LENGTH = 60;

const toast = useToast();
const mounted = useMounted();
const { available } = usePasskeys();
const { formatShortDay } = useFormat();

const {
  data: passkeys,
  error,
  status,
  refresh,
} = await useAsyncData(
  'account:passkeys',
  async () => {
    const { data, error } = await authClient.passkey.listUserPasskeys();
    if (error) throw createError({ statusCode: error.status, message: error.message });
    return data;
  },
  // Call to the better-auth client: in the browser, with its cookies.
  { server: false, default: () => [] },
);

const nameOf = (passkey: Passkey) => passkey.name || t('settings.passkeys.unnamed');

const showError = (failure: { code?: string; status?: number }) =>
  toast.add({ title: authErrorMessage(t, failure), color: 'error' });

const nameSchema = computed(() =>
  z.object({
    name: z
      .string()
      .trim()
      .min(1, t('validation.required'))
      .max(NAME_MAX_LENGTH, t('validation.maxLength', { count: NAME_MAX_LENGTH })),
  }),
);

const addOpen = ref(false);
const added = reactive({ name: '' });

const openAdd = () => {
  added.name = '';
  addOpen.value = true;
};

const add = async () => {
  // The browser asks the device, or a password manager, to create and keep the passkey.
  const { error } = await authClient.passkey.addPasskey({ name: added.name.trim() });
  if (error) {
    if (!isPasskeyDismissed(error)) showError(error);
    return;
  }
  addOpen.value = false;
  toast.add({ title: t('settings.passkeys.added'), color: 'success' });
  await refresh();
};

const renaming = ref<Passkey>();
const renameOpen = ref(false);
const renamed = reactive({ name: '' });

const openRename = (passkey: Passkey) => {
  renaming.value = passkey;
  renamed.name = passkey.name ?? '';
  renameOpen.value = true;
};

const rename = async () => {
  const { error } = await authClient.passkey.updatePasskey({ id: renaming.value!.id, name: renamed.name.trim() });
  if (error) return showError(error);
  renameOpen.value = false;
  await refresh();
};

const removing = ref<Passkey>();

const remove = async () => {
  const { error } = await authClient.passkey.deletePasskey({ id: removing.value!.id });
  if (error) return showError(error);
  removing.value = undefined;
  await refresh();
};
</script>
