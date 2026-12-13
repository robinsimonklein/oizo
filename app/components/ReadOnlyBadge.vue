<template>
  <UTooltip v-if="instance?.frigateReadOnly" :text="t('frigate.readOnlyBadgeHint')">
    <UBadge
      v-bind="$attrs"
      :label="compact ? undefined : t('frigate.readOnlyBadge')"
      :aria-label="compact ? t('frigate.readOnlyBadge') : undefined"
      :square="compact"
      icon="i-ph-eye"
      color="warning"
      variant="subtle"
    />
  </UTooltip>
</template>

<script setup lang="ts">
defineOptions({ inheritAttrs: false });

defineProps<{
  /** Icon only, where the title bar has no room for the text. */
  compact?: boolean;
}>();

const t = useTranslate();
const { instance } = useInstance();
</script>
