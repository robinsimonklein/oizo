<template>
  <div
    class="bg-elevated text-dimmed flex shrink-0 items-center justify-center overflow-hidden rounded-md"
    :class="fill ? 'aspect-square w-full' : 'size-14'"
  >
    <img
      v-if="detectionId && !failed"
      :src="`/api/detections/${detectionId}/${crop ? 'crop.jpg' : 'thumbnail.webp'}`"
      alt=""
      loading="lazy"
      class="size-full object-cover"
      @error="failed = true"
    />
    <UIcon v-else name="i-lucide-bird" class="size-5" />
  </div>
</template>

<script setup lang="ts">
const props = defineProps<{
  detectionId: string | null;
  /** Takes all the available width, as a square. */
  fill?: boolean;
  /** Cropped on the bird rather than Frigate's thumbnail. */
  crop?: boolean;
}>();

const failed = ref(false);
watch(
  () => props.detectionId,
  () => (failed.value = false),
);
</script>
