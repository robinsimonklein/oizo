<template>
  <div
    class="bg-elevated text-dimmed flex shrink-0 items-center justify-center overflow-hidden rounded-md"
    :class="fill ? [wide ? 'aspect-4/3' : 'aspect-square', 'w-full'] : 'size-16'"
  >
    <img
      v-if="detectionId && source"
      :src="`${base}/detections/${detectionId}/${source}`"
      alt=""
      loading="lazy"
      class="size-full object-cover"
      @error="attempt++"
    />
    <UIcon v-else name="i-ph-bird" class="size-5" />
  </div>
</template>

<script setup lang="ts">
const props = withDefaults(
  defineProps<{
    detectionId: string | null;
    /** Takes all the available width, as a square. */
    fill?: boolean;
    /** With `fill`: wider than tall. */
    wide?: boolean;
    /** Where the images are asked for: behind the session, or through a shared link (`/api/public/<token>`). */
    base?: string;
  }>(),
  { base: '/api' },
);

// Cropped on the bird's own box, so that another bird present at the same time stays out of it, and reduced: a crop is
// kept up to 480 pixels, more than a thumbnail needs. Frigate's thumbnail when there is no crop (a detection without
// snapshot).
const SOURCES = ['crop.jpg?w=320&f=webp', 'thumbnail.webp'] as const;
const attempt = ref(0);
const source = computed(() => SOURCES[attempt.value]);
watch(
  () => props.detectionId,
  () => (attempt.value = 0),
);
</script>
