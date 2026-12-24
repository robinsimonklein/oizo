<template>
  <UPopover v-if="source" mode="hover" :open-delay="150" :close-delay="0" :content="{ side: 'left', sideOffset: 8 }">
    <img
      :src="source"
      :alt="t('species.referencePhoto', { species: name })"
      referrerpolicy="no-referrer"
      loading="lazy"
      class="bg-elevated size-12 shrink-0 rounded-md object-cover"
      :class="$attrs.class"
    />
    <template #content>
      <figure>
        <img :src="source" alt="" referrerpolicy="no-referrer" class="size-56 rounded-md object-cover" />
        <figcaption v-if="credit" class="text-muted w-56 px-1.5 py-1 text-xs leading-snug">
          <a :href="credit.source" target="_blank" rel="noopener" class="hover:text-default hover:underline">
            {{ [credit.author, credit.license].filter(Boolean).join(', ') || t('species.photoSource') }}
          </a>
        </figcaption>
      </figure>
    </template>
  </UPopover>
  <span
    v-else
    class="bg-elevated text-dimmed flex size-12 shrink-0 items-center justify-center rounded-md"
    :class="$attrs.class"
  >
    <UIcon name="i-ph-bird" class="size-5" />
  </span>
</template>

<script setup lang="ts">
defineOptions({ inheritAttrs: false });
// What a species looks like, to compare a bird with: a picture of it taken here, otherwise its reference photo. Hovering it
// shows it larger.
const props = defineProps<{
  speciesId: number;
  name: string;
  /** A detection of the species that is certain, when there is one. */
  detectionId: string | null;
}>();

const t = useTranslate();

// Only asked for a species never photographed here; slow the first time, then kept by the server.
const { data: extras } = useFetch<SpeciesExtras>(() => `/api/species/${props.speciesId}/info`, {
  server: false,
  lazy: true,
  immediate: !props.detectionId,
  watch: false,
});

// Otherwise its reference photo, kept by the server, and as a last resort Wikipedia's image.
const source = computed(() => {
  if (props.detectionId) return `/api/detections/${props.detectionId}/crop.jpg?w=640&f=webp`;
  if (extras.value?.photo) return `/api/species/${props.speciesId}/photo?size=large`;
  return extras.value?.info?.imageUrl ?? null;
});
const credit = computed(() => (props.detectionId ? null : (extras.value?.photo ?? null)));
</script>
