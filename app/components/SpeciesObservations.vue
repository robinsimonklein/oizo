<template>
  <ULink
    :to="observations.length === 1 ? inaturalistUrl(observations[0]!) : inaturalistListUrl(observations)"
    target="_blank"
    external
    class="bg-muted hover:bg-elevated flex min-h-15 items-center gap-3.5 rounded-lg px-3 py-2.5"
    data-observations
  >
    <span class="relative shrink-0">
      <img :src="INTEGRATION_LOGOS.inaturalist" alt="" class="size-6 object-contain" />
      <UIcon
        v-if="verdict?.disputed"
        name="i-ph-warning-circle-fill"
        class="text-warning absolute -end-1.5 -bottom-1.5 size-3.5"
      />
      <UIcon
        v-else-if="verdict?.research"
        name="i-ph-seal-check-fill"
        class="text-primary absolute -end-1.5 -bottom-1.5 size-3.5"
      />
    </span>
    <span class="min-w-0 grow">
      <span class="text-highlighted block text-sm font-medium">
        {{ t('species.observations.count', { count: observations.length }) }}
      </span>
      <span
        v-if="verdict"
        class="block text-xs"
        :class="verdict.disputed ? 'text-warning' : 'text-muted'"
        data-verdict
        >{{ verdict.label }}</span
      >
    </span>
    <UIcon name="i-ph-arrow-square-out" class="text-muted size-4.5 shrink-0" />
  </ULink>
</template>

<script setup lang="ts">
// How many of a species' birds are on iNaturalist, what its community says of them in a few words, and the way there.
const props = defineProps<{
  speciesId: number;
  scientificName: string | null;
  /** Their identifiers on iNaturalist, at least one. */
  observations: number[];
}>();

const t = useTranslate();
const site = useSiteQuery();
// Asked apart, and never waited for: without an answer, the count and the link still stand.
const { data: community } = useFetch<InaturalistCommunity[]>(() => `/api/species/${props.speciesId}/community`, {
  query: { site },
  server: false,
});

const verdict = computed(() => {
  const answers = community.value ?? [];
  if (!answers.length) return null;
  const total = props.observations.length;
  const opinions = answers.map(item => communityOpinion(item, props.scientificName));
  const disputed = opinions.filter(item => item.disputed).length;
  const research = opinions.filter(item => item.research).length;
  const label = () => {
    if (disputed) {
      return total === 1
        ? t('inaturalist.community.disputed')
        : t('species.observations.disputed', { count: disputed });
    }
    if (research && total === 1) return t('inaturalist.community.research');
    if (research)
      return t(`species.observations.${research === total ? 'allResearch' : 'research'}`, { count: research });
    return t(`inaturalist.community.${answers.every(item => item.grade === 'casual') ? 'casual' : 'needsId'}`);
  };
  return { disputed, research, label: label() };
});
</script>
