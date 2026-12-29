<template>
  <!-- The projects of iNaturalist an observation is added to, as tags: those by default (settings), or of one sending. -->
  <UFormField v-if="joined?.length || projects.length" :label="label">
    <UInputMenu
      v-model="projects"
      :items="items"
      multiple
      by="id"
      label-key="title"
      :loading="status === 'pending'"
      :placeholder="t('inaturalist.projects.choose')"
      open-on-focus
      class="w-full"
    >
      <template #empty>{{ t('inaturalist.projects.noMatch') }}</template>
    </UInputMenu>
  </UFormField>
  <UFormField v-else-if="joined && emptyLink" :label="label">
    <UButton
      :label="t('inaturalist.projects.join')"
      :to="INATURALIST_PROJECTS_URL"
      target="_blank"
      external
      trailing-icon="i-ph-arrow-square-out"
      color="neutral"
      variant="outline"
    />
  </UFormField>
</template>

<script setup lang="ts">
defineProps<{
  label: string;
  /** Leads to iNaturalist's projects when the account joined none; otherwise nothing shows. */
  emptyLink?: boolean;
}>();
const projects = defineModel<InaturalistProject[]>({ required: true });
const t = useTranslate();

// Asked of iNaturalist each time, without holding the page back: a project joined there shows up at once.
const { data: joined, status } = useFetch<InaturalistProject[]>('/api/integrations/inaturalist/projects', {
  key: 'inaturalist-projects',
  server: false,
  lazy: true,
});
const items = computed(() => joined.value ?? projects.value);
</script>
