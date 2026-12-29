<template>
  <!-- How positions show on iNaturalist: one setting for sending a bird and for the export, obscured by default. -->
  <UFormField :label="t('integrations.inaturalist.geoprivacy')">
    <USelect
      :model-value="modelValue"
      :items="items"
      :ui="{ content: 'min-w-80', itemDescription: 'whitespace-normal' }"
      class="w-full sm:w-56"
      @update:model-value="save($event as Geoprivacy)"
    />
  </UFormField>
</template>

<script setup lang="ts">
defineProps<{ modelValue: Geoprivacy }>();
const emit = defineEmits<{ changed: [integrations: Integrations] }>();

const t = useTranslate();
const toast = useToast();

const items = computed(() =>
  GEOPRIVACIES.map(value => ({ value, label: geoprivacyLabel(t, value), description: geoprivacyHint(t, value) })),
);

const save = async (geoprivacy: Geoprivacy) => {
  try {
    emit(
      'changed',
      await $fetch<Integrations>('/api/integrations/inaturalist', { method: 'PUT', body: { geoprivacy } }),
    );
    toast.add({ title: t('integrations.inaturalist.geoprivacySaved'), color: 'success' });
  } catch (failure) {
    toast.add({ title: errorText(failure) ?? t('common.error'), color: 'error' });
  }
};
</script>
