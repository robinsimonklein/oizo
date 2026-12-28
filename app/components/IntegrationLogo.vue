<template>
  <span
    class="bg-elevated flex shrink-0 items-center justify-center"
    :class="large ? 'size-20 rounded-[1.375rem]' : 'size-12 rounded-[0.8125rem]'"
  >
    <img :src="INTEGRATION_LOGOS[provider]" alt="" class="object-contain" :class="large ? 'size-13' : 'size-8'" />
  </span>
</template>

<script setup lang="ts">
defineProps<{ provider: IntegrationProvider; large?: boolean }>();
</script>
