<template>
  <!-- Frames a bird on its snapshot, laid over an image of the same proportions. -->
  <div
    role="img"
    :aria-label="t('visit.birdFrame')"
    class="pointer-events-none absolute rounded-sm border-2 border-white shadow-[0_0_0_1px_rgb(0_0_0/0.6)]"
    :style="{
      left: `${box[0] * 100}%`,
      top: `${box[1] * 100}%`,
      width: `${box[2] * 100}%`,
      height: `${box[3] * 100}%`,
    }"
  />
</template>

<script setup lang="ts">
defineProps<{ box: Box }>();

const t = useTranslate();
</script>
