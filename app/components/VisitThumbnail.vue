<template>
  <div
    class="bg-elevated text-dimmed flex shrink-0 items-center justify-center overflow-hidden rounded-md"
    :class="fill ? 'aspect-square w-full' : 'size-14'"
  >
    <img
      v-if="detectionId && source"
      :src="`/api/detections/${detectionId}/${source}`"
      alt=""
      loading="lazy"
      class="size-full object-cover"
      @error="attempt++"
    />
    <UIcon v-else name="i-lucide-bird" class="size-5" />
  </div>
</template>

<script setup lang="ts">
const props = defineProps<{
  detectionId: string | null;
  /** Takes all the available width, as a square. */
  fill?: boolean;
}>();

// Cropped on the bird's own box, so that another bird present at the same time stays out of it. Frigate's thumbnail
// when there is no crop (a detection without snapshot).
const SOURCES = ['crop.jpg', 'thumbnail.webp'] as const;
const attempt = ref(0);
const source = computed(() => SOURCES[attempt.value]);
watch(
  () => props.detectionId,
  () => (attempt.value = 0),
);
</script>
