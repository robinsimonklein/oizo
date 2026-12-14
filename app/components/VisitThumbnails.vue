<template>
  <VisitThumbnail v-if="shown.length < 2" :detection-id="shown[0] ?? null" :base="base" />
  <!-- Several species: one image each, sharing the same square. -->
  <div v-else class="bg-elevated grid size-16 shrink-0 grid-cols-2 grid-rows-2 gap-px overflow-hidden rounded-md">
    <img
      v-for="(id, index) in shown"
      :key="id"
      :src="`${base}/detections/${id}/crop.jpg?w=160&f=webp`"
      alt=""
      loading="lazy"
      class="size-full object-cover"
      :class="shown.length === 2 || (shown.length === 3 && index === 0) ? 'col-span-2' : ''"
    />
  </div>
</template>

<script setup lang="ts">
// A visit in a list: its bird, or one bird of each of its species (four at most) when it has several.
const props = withDefaults(
  defineProps<{
    /** The best image of each species, the most seen first. */
    covers: (string | null)[];
    /** The visit's own image, when no species has one. */
    fallback?: string | null;
    /** Where the images are asked for: behind the session, or through a shared link (`/api/public/<token>`). */
    base?: string;
  }>(),
  { base: '/api', fallback: null },
);

const shown = computed(() => {
  const ids = [...new Set(props.covers.filter(id => id !== null))].slice(0, 4);
  return ids.length || !props.fallback ? ids : [props.fallback];
});
</script>
