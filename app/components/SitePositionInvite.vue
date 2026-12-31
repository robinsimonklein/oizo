<template>
  <section
    v-if="card"
    class="bg-muted border-default flex flex-col items-start rounded-xl border p-5"
    :aria-label="title"
    data-place-site
  >
    <span class="bg-accented mb-3.5 flex size-11.5 items-center justify-center rounded-full">
      <UIcon name="i-ph-map-pin-line" class="text-primary size-6" />
    </span>
    <h2 class="text-highlighted text-xl leading-snug font-semibold tracking-tight text-balance">{{ title }}</h2>
    <p class="mt-1.5 mb-4 text-[0.9375rem]">{{ t('sites.invite.description') }}</p>
    <UButton :label="t('sites.noPosition.action')" icon="i-ph-map-trifold" @click="emit('place')" />
  </section>
  <button
    v-else
    type="button"
    class="hover:border-accented border-default flex min-h-15 w-full items-center gap-3 rounded-xl border py-2 ps-2.5 pe-3 text-start transition-colors"
    data-place-site
    @click="emit('place')"
  >
    <span class="bg-accented flex size-9.5 shrink-0 items-center justify-center rounded-full">
      <UIcon name="i-ph-map-pin-line" class="text-primary size-5" />
    </span>
    <span class="min-w-0 grow">
      <span class="text-highlighted block truncate text-[0.9375rem] leading-snug font-semibold">{{ title }}</span>
      <span class="text-toned block text-sm leading-snug">{{ t('sites.invite.hint') }}</span>
    </span>
    <UIcon name="i-ph-caret-right" class="text-toned size-4 shrink-0" />
  </button>
</template>

<script setup lang="ts">
// Stands where the weather of a site would be, as long as it has no position: in one line, or in a card on a wide
// screen. For an administrator, who alone can place it.
const props = defineProps<{ site: Site; card?: boolean }>();
const emit = defineEmits<{ place: [] }>();

const t = useTranslate();
const title = computed(() => t('sites.noPosition.title', { sites: props.site.name }));
</script>
