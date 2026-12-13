<template>
  <nav
    :aria-label="t('nav.main')"
    class="border-default bg-default grid shrink-0 grid-cols-5 border-t pb-[env(safe-area-inset-bottom)] md:hidden"
  >
    <ULink
      v-for="item in NAV_ITEMS"
      :key="item.to"
      :to="item.to"
      class="flex h-14 flex-col items-center justify-center gap-1 text-[0.6875rem] font-medium"
      active-class="text-highlighted"
      inactive-class="text-dimmed"
    >
      <UIcon :name="isNavActive(item.to, route.path) ? item.activeIcon : item.icon" class="size-5" />
      {{ t(`nav.${item.key}`) }}
    </ULink>
  </nav>
</template>

<script setup lang="ts">
const t = useTranslate();
const route = useRoute();
</script>
