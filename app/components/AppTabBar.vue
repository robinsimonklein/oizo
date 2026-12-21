<template>
  <nav
    :aria-label="t('nav.main')"
    data-tab-bar
    class="border-default bg-default grid shrink-0 border-t pb-[env(safe-area-inset-bottom)] md:hidden"
    :style="{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }"
  >
    <ULink
      v-for="item in items"
      :key="item.to"
      :to="item.to"
      class="flex h-14 min-w-0 flex-col items-center justify-center gap-1 text-[0.6875rem] font-medium"
      active-class="text-highlighted"
      inactive-class="text-dimmed"
    >
      <UIcon :name="isNavActive(item.to, route.path) ? item.activeIcon : item.icon" class="size-5" />
      <span class="max-w-full truncate px-0.5">{{ t(`nav.${item.key}`) }}</span>
    </ULink>
  </nav>
</template>

<script setup lang="ts">
const t = useTranslate();
const route = useRoute();
const { isAdmin } = useUserSession();
const items = computed(() => navItemsFor(isAdmin.value));
</script>
