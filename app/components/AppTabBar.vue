<template>
  <nav
    :aria-label="t('nav.main')"
    data-tab-bar
    class="border-default bg-default sticky bottom-0 z-30 grid shrink-0 border-t pb-[env(safe-area-inset-bottom)] md:hidden"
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
      <span class="relative">
        <UIcon :name="isNavActive(item.to, route.path) ? item.activeIcon : item.icon" class="block size-5" />
        <!-- What is left to review, on the corner of "Visits". -->
        <span
          v-if="item.review && toReview"
          class="bg-warning text-inverted absolute -top-1.5 left-3 min-w-4 rounded-full px-1 text-center text-[0.625rem] leading-4 font-semibold tabular-nums"
          :aria-label="t('nav.toReview', { count: toReview })"
          data-to-review
        >
          {{ toReview > 99 ? '99+' : toReview }}
        </span>
      </span>
      <span class="max-w-full truncate px-0.5">{{ t(`nav.${item.key}`) }}</span>
    </ULink>
  </nav>
</template>

<script setup lang="ts">
const t = useTranslate();
const route = useRoute();
const { isAdmin } = useUserSession();
const items = computed(() => navItemsFor(isAdmin.value));
const toReview = useReviewCount();
</script>
