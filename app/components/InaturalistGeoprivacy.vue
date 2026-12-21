<template>
  <!-- How positions show on iNaturalist: one setting for sending a bird and for the export, blurred by default. -->
  <UFormField :label="t('integrations.inaturalist.geoprivacy')" :help="t('integrations.inaturalist.geoprivacyHint')">
    <USelect
      :model-value="modelValue"
      :items="items"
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

const items = computed(() => GEOPRIVACIES.map(value => ({ value, label: geoprivacyLabel(t, value) })));

const save = async (geoprivacy: Geoprivacy) => {
  try {
    emit(
      'changed',
      await $fetch<Integrations>('/api/integrations/inaturalist', { method: 'PUT', body: { geoprivacy } }),
    );
    toast.add({ title: t('integrations.inaturalist.geoprivacySaved'), color: 'success' });
  } catch (failure) {
    const data = (failure as { data?: { message?: string } }).data;
    toast.add({ title: data?.message ?? t('common.error'), color: 'error' });
  }
};
</script>
