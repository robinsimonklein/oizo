<template>
  <UApp :locale="uiLocale">
    <NuxtRouteAnnouncer />
    <NuxtLayout>
      <NuxtPage />
    </NuxtLayout>
  </UApp>
</template>

<script setup lang="ts">
import * as locales from '@nuxt/ui/locale';

// Nuxt UI's own texts (calendar, empty states, aria labels…) follow the language of the interface.
const { locale } = useI18n();
const uiLocale = computed(() => locales[locale.value as Locale]);

useHead({ htmlAttrs: { lang: () => uiLocale.value.code, dir: () => uiLocale.value.dir } });
</script>
