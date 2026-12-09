<template>
  <USelect
    :model-value="locale"
    :items="choices"
    value-key="value"
    icon="i-lucide-languages"
    color="neutral"
    variant="ghost"
    :size="size"
    :aria-label="t('language.label')"
    :class="block ? 'w-full' : 'w-auto'"
    @update:model-value="switchTo($event as Locale)"
  />
</template>

<script setup lang="ts">
defineProps<{ size?: 'xs' | 'sm' | 'md'; block?: boolean }>();

const t = useTranslate();
const { locale, choices, switchTo } = useLocale();
</script>
