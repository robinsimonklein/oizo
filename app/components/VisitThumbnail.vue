<template>
  <div
    class="bg-elevated text-dimmed flex shrink-0 items-center justify-center overflow-hidden rounded-md"
    :class="scene ? 'aspect-4/3 w-full' : fill ? 'aspect-square w-full' : 'size-16'"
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
    /** A card, wider than tall: the bird in its surroundings, rather than up close. Takes all the available width. */
    scene?: boolean;
    /** Where the images are asked for: behind the session, or through a shared link (`/api/public/<token>`). */
    base?: string;
  }>(),
  { base: '/api' },
);

// Cropped on the bird's own box, so that another bird present at the same time stays out of it, and reduced: a crop is
// kept up to 480 pixels, more than a thumbnail needs. Frigate's thumbnail when there is no crop (a detection without
// snapshot).
const CLOSE = ['crop.jpg?w=320&f=webp', 'thumbnail.webp'];
// Not cut without the bird's box, nor without a snapshot: the crop then.
const sources = computed(() => (props.scene ? ['scene.webp', ...CLOSE] : CLOSE));
const attempt = ref(0);
const source = computed(() => sources.value[attempt.value]);
watch(
  () => props.detectionId,
  () => (attempt.value = 0),
);
</script>
