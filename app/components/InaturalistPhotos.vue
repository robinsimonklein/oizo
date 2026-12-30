<template>
  <div class="space-y-4">
    <ul class="grid grid-cols-3 gap-2" data-vaul-no-drag>
      <li v-for="photo in offered" :key="photo">
        <button
          type="button"
          class="bg-elevated outline-primary/25 relative block aspect-4/3 w-full cursor-pointer overflow-hidden rounded-lg focus-visible:outline-3"
          :aria-label="labelOf(photo)"
          :aria-pressed="photos.includes(photo)"
          @click="toggle(photo)"
        >
          <img :src="inaturalistPhotoUrl(base, bird, photo)" alt="" class="size-full object-cover" />
          <template v-if="photos.includes(photo)">
            <span class="ring-primary absolute inset-0 rounded-lg ring-3 ring-inset" />
            <span
              class="bg-primary text-inverted absolute end-1.5 top-1.5 flex size-6 items-center justify-center rounded-full text-xs font-semibold tabular-nums"
              >{{ photos.indexOf(photo) + 1 }}</span
            >
          </template>
        </button>
      </li>
      <template v-if="status === 'pending'">
        <li v-for="index in 4" :key="`waiting-${index}`"><USkeleton class="aspect-4/3 w-full rounded-lg" /></li>
      </template>
    </ul>

    <UButton
      v-if="moments?.length && !more"
      :label="t('inaturalist.photos.more')"
      icon="i-ph-film-strip"
      color="neutral"
      variant="ghost"
      block
      class="justify-start"
      @click="more = true"
    />
    <UButton
      :label="t('inaturalist.photos.keep', { count: photos.length })"
      :disabled="!photos.length"
      block
      data-keep
      @click="emit('done')"
    />
  </div>
</template>

<script setup lang="ts">
// The photos of an observation, in the order they are pressed: those of the bird's best image, and moments of the
// visit's video while it was there.
const { base, bird } = defineProps<{
  /** Address of the species' sending: `/api/visits/<id>/inaturalist/<species>`. */
  base: string;
  bird: InaturalistSpecies;
}>();
const photos = defineModel<InaturalistPhoto[]>({ required: true });
const emit = defineEmits<{ done: [] }>();
const t = useTranslate();

// A few moments at first; all of them take longer to cut.
const more = ref(false);
const { data: moments, status } = useFetch<number[]>(() => `${base}/photos`, {
  query: { more },
  server: false,
  lazy: true,
});
const offered = computed(() => [
  ...defaultPhotos(bird),
  // The moments chosen are among them, whatever is being asked.
  ...[...new Set([...(moments.value ?? []), ...photos.value.filter(photo => typeof photo === 'number')])].sort(
    (a, b) => a - b,
  ),
]);

const labelOf = (photo: InaturalistPhoto) => t(`inaturalist.photos.${typeof photo === 'number' ? 'video' : photo}`);
const toggle = (photo: InaturalistPhoto) => {
  if (photos.value.includes(photo)) photos.value = photos.value.filter(item => item !== photo);
  else if (photos.value.length < MAX_PHOTOS) photos.value = [...photos.value, photo];
};
</script>
