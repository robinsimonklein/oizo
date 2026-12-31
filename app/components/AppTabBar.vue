<template>
  <!-- The page fades out behind the bar, rather than being cut short in the strip left under it. Safari gives its
       own bar the background color of what stays at the bottom of the page: a mask over it, not a gradient. -->
  <div
    aria-hidden="true"
    class="bg-default pointer-events-none fixed inset-x-0 bottom-0 z-20 h-[calc(var(--tab-bar-gap)+2.25rem)] mask-[linear-gradient(to_top,black_15%,transparent)] md:hidden"
  />
  <nav
    :aria-label="t('nav.main')"
    data-tab-bar
    class="bg-default/72 sticky bottom-(--tab-bar-gap) z-30 mx-2 mb-(--tab-bar-gap) flex shrink-0 rounded-full border border-(--ui-text-highlighted)/10 px-1.5 shadow-lg backdrop-blur-xl backdrop-saturate-150 min-[22.5rem]:mx-4 md:hidden"
  >
    <!-- As wide as its name needs, plus an equal share of what is left: no name is cut short on a narrow screen. -->
    <ULink
      v-for="item in items"
      :key="item.to"
      :to="item.to"
      :active="isNavActive(item.to, route.path)"
      class="flex h-14 min-w-0 flex-auto flex-col items-center justify-center gap-1 text-[0.6875rem] font-medium"
      active-class="text-highlighted"
      inactive-class="text-toned"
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
// Floats over the page, which passes behind it. It keeps its own place at the end of the page, so that the last lines
// can always be brought above it.
const t = useTranslate();
const route = useRoute();
const { isAdmin } = useUserSession();
const items = computed(() => navItemsFor(isAdmin.value));
const toReview = useReviewCount();
</script>
