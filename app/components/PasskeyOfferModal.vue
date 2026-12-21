<template>
  <!-- Closing the window counts as "Not now": the offer is made once. -->
  <UModal
    :open="open"
    :title="t('settings.passkeys.offer.title')"
    :description="t('settings.passkeys.offer.description')"
    @update:open="later"
  >
    <template #footer>
      <UButton :label="t('settings.passkeys.offer.later')" color="neutral" variant="ghost" @click="later" />
      <UButton :label="t('settings.passkeys.offer.create')" icon="i-ph-fingerprint" loading-auto @click="accept" />
    </template>
  </UModal>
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
