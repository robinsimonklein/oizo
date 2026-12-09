<template>
  <NuxtTime
    :datetime="at"
    :locale="intlLocale"
    hour="2-digit"
    minute="2-digit"
    :second="seconds ? '2-digit' : undefined"
  />
</template>

<script setup lang="ts">
// `NuxtTime` renders the time in the browser's time zone, with no mismatch between the server's rendering and the
// page's hydration.
defineProps<{ at: string | Date; seconds?: boolean }>();

const { intlLocale } = useFormat();
</script>
