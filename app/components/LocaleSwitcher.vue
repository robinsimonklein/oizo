<template>
  <UDropdownMenu :items="items" :content="{ align: 'end' }">
    <button
      v-bind="$attrs"
      type="button"
      :aria-label="t('language.current', { language: LOCALE_NAMES[locale as Locale] })"
      class="inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-full border bg-transparent px-3 text-[0.8125rem] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2"
      :class="
        onPrint
          ? 'border-[#1e2b24]/25 text-[#1e2b24] hover:bg-[#1e2b24]/5 focus-visible:outline-[#1e2b24]'
          : 'border-accented text-toned hover:bg-elevated/50 hover:text-highlighted focus-visible:outline-primary'
      "
    >
      <UIcon name="i-ph-globe-simple" class="size-4" />
      {{ locale.toUpperCase() }}
    </button>
  </UDropdownMenu>
</template>

<script setup lang="ts">
import type { DropdownMenuItem } from '@nuxt/ui';

// The classes of the caller (placement) go to the button, not to the menu.
defineOptions({ inheritAttrs: false });

defineProps<{
  /** Over one of the sign-in page's prints, which are always light: dark whatever the theme. */
  onPrint?: boolean;
}>();

const t = useTranslate();
const { locale, choices, switchTo } = useLocale();

const items = computed<DropdownMenuItem[]>(() =>
  choices.map(choice => ({
    label: choice.label,
    type: 'checkbox',
    checked: choice.value === locale.value,
    onSelect: () => switchTo(choice.value),
  })),
);
</script>
