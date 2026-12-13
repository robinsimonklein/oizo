<template>
  <USelect
    :model-value="locale"
    :items="choices"
    value-key="value"
    :icon="plain ? undefined : 'i-ph-translate'"
    color="neutral"
    variant="ghost"
    :size="size"
    :aria-label="t('language.label')"
    :class="block ? 'w-full' : 'w-auto'"
    @update:model-value="switchTo($event as Locale)"
  />
</template>

<script setup lang="ts">
defineProps<{
  size?: 'xs' | 'sm' | 'md';
  block?: boolean;
  /** Without its icon, where the row it sits in already shows one. */
  plain?: boolean;
}>();

const t = useTranslate();
const { locale, choices, switchTo } = useLocale();
</script>
