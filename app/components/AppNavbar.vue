<template>
  <UDashboardNavbar :title="title" :toggle="false">
    <template v-if="$slots.title" #title><slot name="title" /></template>

    <template v-if="back" #leading>
      <UButton
        :to="back"
        icon="i-lucide-chevron-left"
        color="neutral"
        variant="ghost"
        :aria-label="t('common.back')"
        :class="backUntil === 'detail' ? 'detail:hidden' : 'md:hidden'"
      />
    </template>

    <template #right>
      <slot />
      <!-- On large screens, the site picker is in the side column. -->
      <SiteSelector v-if="site" class="md:hidden" />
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
