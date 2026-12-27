<template>
  <div
    class="border-default bg-muted text-dimmed relative flex aspect-video items-center justify-center overflow-hidden rounded-lg border"
  >
    <UIcon v-if="failed" name="i-ph-video-camera-slash" class="size-6" />
    <img v-else :src="src" :alt="alt" class="absolute inset-0 size-full object-cover" @error="failed = true" />
  </div>
</template>

<script setup lang="ts">
// The latest image of a camera, as it is when the page opens: to recognize it, not to watch it (`CameraSnapshot`).
const props = defineProps<{ src: string; alt: string }>();
const failed = ref(false);
watch(
  () => props.src,
  () => (failed.value = false),
);
</script>
