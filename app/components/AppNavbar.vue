<template>
  <UDashboardNavbar :title="title" :toggle="false">
    <template v-if="$slots.title" #title><slot name="title" /></template>

    <template v-if="back" #leading>
      <UButton
        :to="back"
        icon="i-ph-caret-left"
        color="neutral"
        variant="ghost"
        :aria-label="t('common.back')"
        :class="backUntil === 'detail' ? 'detail:hidden' : 'md:hidden'"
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

defineProps<{
  title: string;
  /** Page to go back to, shown while the previous page is not visible alongside. */
  back?: string;
  backUntil?: 'md' | 'detail';
  /** Shows the site selector. */
  site?: boolean;
}>();
</script>
