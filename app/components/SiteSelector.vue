<template>
  <!-- With a single site, there is nothing to choose. -->
  <UDropdownMenu v-if="sites.length > 1" :items="items">
    <UButton
      :label="label"
      icon="i-lucide-map-pin"
      trailing-icon="i-lucide-chevron-down"
      color="neutral"
      variant="outline"
      v-bind="$attrs"
    />
  </UDropdownMenu>
</template>

<script setup lang="ts">
import type { DropdownMenuItem } from '@nuxt/ui';

defineOptions({ inheritAttrs: false });

const t = useTranslate();
const site = useSite();
const { data: sites } = useSites();

// A site deleted in the meantime goes back to "All sites".
const current = computed(() => sites.value.find(item => item.id === site.value));
const label = computed(() => current.value?.name ?? t('sites.all'));

const items = computed<DropdownMenuItem[]>(() =>
  [{ id: null, name: t('sites.all') }, ...sites.value].map(item => ({
    label: item.name,
    type: 'checkbox' as const,
    checked: (current.value?.id ?? null) === item.id,
    onSelect: () => (site.value = item.id),
  })),
);
</script>
