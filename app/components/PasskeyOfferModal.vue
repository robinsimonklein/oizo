<template>
  <!-- Closing the window counts as "Not now": the offer is made once. -->
  <ResponsiveModal
    :open="open"
    :title="t('settings.passkeys.offer.title')"
    :description="t('settings.passkeys.offer.description')"
    @update:open="later"
  >
    <template #footer="{ sheet }">
      <UButton
        :label="t('settings.passkeys.offer.later')"
        color="neutral"
        :variant="sheet ? 'soft' : 'ghost'"
        v-bind="sheet ? SHEET_BUTTON : {}"
        @click="later"
      />
      <UButton
        :label="t('settings.passkeys.offer.create')"
        icon="i-ph-fingerprint"
        v-bind="sheet ? SHEET_BUTTON : {}"
        loading-auto
        @click="accept"
      />
    </template>
  </ResponsiveModal>
</template>

<script setup lang="ts">
const t = useTranslate();
const { pending, due, create, later } = usePasskeyOffer();

// Right after a sign-in with the password, where a passkey would have spared it.
const open = computed(() => pending.value && due.value);

const accept = async () => {
  if (await create()) pending.value = false;
};
</script>
