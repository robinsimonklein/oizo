<template>
  <div class="flex min-h-dvh flex-col">
    <!-- Shared links: no navigation, nothing of the instance beyond what the link shows. -->
    <header class="border-default flex items-center gap-2 border-b px-4 py-2">
      <span class="text-highlighted font-semibold tracking-tight">Oizo</span>
      <span class="grow" />
      <LocaleSwitcher size="sm" />
      <UColorModeButton />
    </header>
    <main class="mx-auto w-full max-w-3xl grow px-4 py-6">
      <slot />
    </main>
    <footer class="text-dimmed px-4 pb-6 text-center text-xs">{{ t('public.sharedWith') }}</footer>
  </div>
</template>

<script setup lang="ts">
const t = useTranslate();
</script>
