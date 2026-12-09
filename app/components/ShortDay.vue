<template>
  <NuxtTime :datetime="at" :locale="intlLocale" day="numeric" month="short" />
</template>

<script setup lang="ts">
// "8 Dec", "8 déc.": see `TimeOfDay`.
defineProps<{ at: string | Date }>();

const { intlLocale } = useFormat();
</script>
