<template>
  <div class="flex min-h-dvh flex-col">
    <!-- Shared links: no navigation, nothing of the instance beyond what the link shows. -->
    <header class="border-default flex items-center gap-2 border-b px-4 py-2">
      <span class="text-highlighted font-semibold tracking-tight">Oizo</span>
      <span class="grow" />
      <LocaleSwitcher />
      <ColorModeMenu />
    </header>
    <main class="mx-auto w-full max-w-3xl grow px-4 py-6">
      <slot />
    </main>
    <footer class="text-dimmed space-y-1 px-4 pb-6 text-center text-xs">
      <p>{{ t('public.sharedWith') }}</p>
      <!-- Every shared page names species. -->
      <SourceCredit
        keypath="public.namesCredit"
        name="IOC World Bird List 15.2"
        url="https://www.worldbirdnames.org"
        license="CC BY 3.0"
        license-url="https://creativecommons.org/licenses/by/3.0"
      />
    </footer>
  </div>
</template>

<script setup lang="ts">
const t = useTranslate();
</script>
