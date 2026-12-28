<template>
  <UApp :locale="uiLocale">
    <main class="flex min-h-dvh flex-col items-center justify-center gap-2 px-5 py-12 text-center">
      <UIcon :name="missing ? 'i-ph-bird' : 'i-ph-warning-circle'" class="text-primary mb-2 size-12" />
      <h1 class="text-highlighted text-2xl font-semibold tracking-tight">
        {{ t(missing ? 'errorPage.missing' : 'errorPage.failed') }}
      </h1>
      <p class="text-muted max-w-sm">{{ t(missing ? 'errorPage.missingHint' : 'errorPage.failedHint') }}</p>
      <UButton :label="t('errorPage.home')" size="lg" class="mt-4" @click="clearError({ redirect: '/' })" />
    </main>
  </UApp>
</template>

<script setup lang="ts">
import type { NuxtError } from '#app';
import * as locales from '@nuxt/ui/locale';

// An address that leads nowhere, or a page that could not be shown.
const props = defineProps<{ error: NuxtError }>();

const t = useTranslate();
const { locale } = useI18n();
const uiLocale = computed(() => locales[locale.value as Locale]);
const missing = computed(() => props.error.status === 404);

useHead({
  title: () => `${t(missing.value ? 'errorPage.missing' : 'errorPage.failed')} · Oizo`,
  htmlAttrs: { lang: () => uiLocale.value.code, dir: () => uiLocale.value.dir },
});
</script>
