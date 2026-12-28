<template>
  <!-- On a phone, it stays above the page that scrolls, and covers what passes under the status bar. -->
  <UDashboardNavbar
    :title="title"
    :toggle="false"
    data-app-navbar
    class="max-md:bg-default max-md:sticky max-md:top-0 max-md:z-30 max-md:-mt-[env(safe-area-inset-top)] max-md:h-[calc(var(--ui-header-height)+env(safe-area-inset-top))] max-md:pt-[env(safe-area-inset-top)]"
  >
    <template v-if="$slots.title" #title><slot name="title" /></template>

    <template v-if="back" #leading>
      <UButton
        :to="back"
        icon="i-ph-caret-left"
        color="neutral"
        variant="ghost"
        :aria-label="t('common.back')"
        :class="{ detail: 'detail:hidden', md: 'md:hidden', always: '' }[backUntil]"
      />
    </template>

    <template #right>
      <slot />
      <!-- One reminder per screen: in the side column on large screens, on top-level pages on phones, where it is
           reduced to its icon to leave the title its room. -->
      <ReadOnlyBadge v-if="!back" compact class="md:hidden" />
      <!-- On large screens, the site picker is in the side column. A long site name is cut before the title is. -->
      <SiteSelector v-if="site" class="max-w-44 md:hidden" />
    </template>
  </UDashboardNavbar>
</template>

<script setup lang="ts">
const t = useTranslate();

const { backUntil = 'md' } = defineProps<{
  title: string;
  /** Page to go back to, shown while the previous page is not visible alongside. */
  back?: string;
  /** `always`: the previous page is never alongside. */
  backUntil?: 'md' | 'detail' | 'always';
  /** Shows the site selector. */
  site?: boolean;
}>();
</script>
