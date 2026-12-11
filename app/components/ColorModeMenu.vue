<template>
  <!-- The preference lives in the browser: the server only knows "system". -->
  <ClientOnly>
    <UDropdownMenu :items="items" :content="{ align: 'end' }">
      <UButton :icon="icons[preference]" color="neutral" variant="ghost" :aria-label="t('settings.appearance')" />
    </UDropdownMenu>

    <template #fallback>
      <UButton :icon="icons.system" color="neutral" variant="ghost" :aria-label="t('settings.appearance')" disabled />
    </template>
  </ClientOnly>
</template>

<script setup lang="ts">
import type { DropdownMenuItem } from '@nuxt/ui';
import { useLocale as useUiLocale } from '@nuxt/ui/composables';

type Preference = 'system' | 'light' | 'dark';

const t = useTranslate();
const { t: uiT } = useUiLocale();
const colorMode = useColorMode();
const appConfig = useAppConfig();

const icons = computed<Record<Preference, string>>(() => ({
  system: appConfig.ui.icons.system,
  light: appConfig.ui.icons.light,
  dark: appConfig.ui.icons.dark,
}));

const preference = computed<Preference>(() =>
  colorMode.preference === 'light' || colorMode.preference === 'dark' ? colorMode.preference : 'system',
);

const items = computed<DropdownMenuItem[]>(() =>
  (['system', 'light', 'dark'] as const).map(value => ({
    label: uiT(`colorMode.${value}`),
    icon: icons.value[value],
    type: 'checkbox',
    checked: preference.value === value,
    onSelect: () => (colorMode.preference = value),
  })),
);
</script>
