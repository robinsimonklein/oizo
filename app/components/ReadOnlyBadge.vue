<template>
  <UTooltip v-if="instance?.frigateReadOnly" :text="t('frigate.readOnlyBadgeHint')">
    <UBadge v-bind="$attrs" :label="t('frigate.readOnlyBadge')" icon="i-lucide-eye" color="warning" variant="subtle" />
  </UTooltip>
</template>

<script setup lang="ts">
defineOptions({ inheritAttrs: false });

const t = useTranslate();
const { instance } = useInstance();
</script>
