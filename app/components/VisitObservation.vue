<template>
  <div class="border-default mt-3 space-y-2.5 border-t pt-3">
    <!-- Corrected here after it was sent: iNaturalist still holds the species before. -->
    <div v-if="!stands" class="space-y-2.5" data-told-otherwise>
      <p class="flex items-center gap-2">
        <UIcon name="i-ph-warning-circle-fill" class="text-warning size-5 shrink-0" />
        <span class="text-highlighted font-medium">
          {{ t('inaturalist.toldOtherwise', { species: observation.taxonName ?? observation.name }) }}
        </span>
      </p>
    </div>
    <!-- Sent under its genus or family, to ask which species it is. -->
    <p v-else-if="observation.taxonRank !== 'species'" class="flex items-center gap-2" data-sent-under>
      <UIcon name="i-ph-tree-structure" class="text-primary size-5 shrink-0" />
      <span class="text-highlighted min-w-0 grow font-medium">
        {{ t(`inaturalist.sentUnder.${observation.taxonRank}`) }} <i>{{ observation.taxonName }}</i>
      </span>
    </p>
    <!-- What the community says, once iNaturalist answered: without it, the observation and its link still stand. -->
    <template v-if="community && opinion">
      <p class="flex items-center gap-2">
        <UIcon v-if="opinion.disputed" name="i-ph-warning-circle-fill" class="text-warning size-5 shrink-0" />
        <UIcon v-else-if="opinion.research" name="i-ph-seal-check-fill" class="text-primary size-5 shrink-0" />
        <UIcon v-else-if="asks" name="i-ph-chat-circle" class="text-primary size-5 shrink-0" />
        <span class="text-highlighted min-w-0 grow font-medium" data-verdict>{{ verdict }}</span>
        <span class="text-muted shrink-0 text-xs">{{ counts }}</span>
      </p>
      <ul v-if="shown.length" class="space-y-1.5">
        <li v-for="item in shown" :key="item.login" class="flex items-center gap-2 text-sm">
          <span class="truncate">{{ item.login }}</span>
          <span class="text-muted shrink-0 text-xs">{{ formatShortDay(item.at) }}</span>
          <span class="grow" />
          <UIcon
            v-if="opinion.agreeing.includes(item)"
            name="i-ph-check"
            class="text-primary size-4 shrink-0"
            :aria-label="t('inaturalist.community.agrees')"
          />
          <span
            v-else
            class="truncate text-xs"
            :class="opinion.opposing.includes(item) ? 'text-warning' : 'text-muted'"
          >
            {{ item.name }}
          </span>
        </li>
        <li v-if="hidden" class="text-muted text-xs">{{ t('inaturalist.community.others', { count: hidden }) }}</li>
      </ul>
    </template>

    <p class="text-muted flex items-center gap-3 text-xs tabular-nums">
      <template v-if="community">
        <span class="flex items-center gap-1" :aria-label="`${t('inaturalist.community.faves')} ${community.faves}`">
          <UIcon name="i-ph-star" class="size-4" />{{ community.faves }}
        </span>
        <span
          class="flex items-center gap-1"
          :aria-label="`${t('inaturalist.community.comments')} ${community.comments}`"
        >
          <UIcon name="i-ph-chat-circle" class="size-4" />{{ community.comments }}
        </span>
      </template>
      <span class="min-w-0 grow truncate" :class="community ? 'text-end' : ''">
        {{ [formatShortDay(observation.sentAt), ...observation.projects.map(project => project.title)].join(' · ') }}
      </span>
    </p>

    <!-- Settled here since: iNaturalist is told the species when asked. -->
    <UButton
      v-if="reidentify && species.reviewed && (!stands || asks)"
      :label="t('inaturalist.update')"
      block
      loading-auto
      data-reidentify
      @click="reidentify?.()"
    />
    <!-- Never corrected nor confirmed by itself: a person looks at the bird again first. -->
    <UButton
      v-if="editable && proposed"
      :variant="stands && !(asks && species.reviewed) ? 'solid' : 'outline'"
      :label="
        t(`inaturalist.community.${proposed.speciesId === species.id ? 'confirm' : 'adopt'}`, {
          species: proposed.name,
        })
      "
      block
      loading-auto
      data-adopt
      @click="adopt?.(proposed!.speciesId!)"
    />
    <div class="flex flex-wrap gap-1.5">
      <UButton
        :label="t('inaturalist.view')"
        :to="observation.url"
        target="_blank"
        external
        trailing-icon="i-ph-arrow-square-out"
        color="neutral"
        variant="outline"
        class="max-md:grow max-md:justify-center"
      />
      <!-- Removing deletes the observation on iNaturalist: asked twice. -->
      <UButton
        v-if="remove"
        :label="t(removing ? 'inaturalist.confirmRemove' : 'inaturalist.remove')"
        :color="removing ? 'error' : 'neutral'"
        :variant="removing ? 'soft' : 'ghost'"
        loading-auto
        data-remove
        @click="askRemoval"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
// A bird's observation on iNaturalist, opened under its row on the visit's page: what the community says of it, and the
// way there.
const props = defineProps<{
  species: VisitSpecies;
  observation: VisitObservation;
  community?: InaturalistCommunity;
  /** The species can be corrected as the community says. */
  editable?: boolean;
  /** Gives the birds the community's species, or confirms it as theirs. */
  adopt?: (_speciesId: number) => Promise<void>;
  /** Tells iNaturalist the species the bird has here now, for who may. */
  reidentify?: () => Promise<void>;
  /** Takes the observation back, for who may. */
  remove?: () => Promise<void>;
}>();

const t = useTranslate();
const { formatShortDay } = useFormat();

const opinion = computed(() => props.community && communityOpinion(props.community, props.species.scientificName));
const stands = computed(() => toldStands(props.observation, props.species));
const asks = computed(() => props.observation.taxonRank !== 'species');
// The species the community gives, when it is one of the application's and not already what the bird is here.
const proposed = computed(() => {
  const given = opinion.value?.answer ?? opinion.value?.suggested;
  if (!given?.speciesId) return null;
  return given.speciesId === props.species.id && props.species.reviewed ? null : given;
});
const verdict = computed(() => {
  const { answer, suggested, disputed, research } = opinion.value!;
  if (answer) return answer.name;
  if (suggested) return t('inaturalist.community.suggested', { species: suggested.name });
  if (disputed) return t('inaturalist.community.disputed');
  if (research) return t('inaturalist.community.research');
  return t(props.community!.grade === 'casual' ? 'inaturalist.community.casual' : 'inaturalist.community.needsId');
});
const counts = computed(() => {
  const { agreeing, opposing, answer } = opinion.value!;
  if (asks.value)
    return t('inaturalist.community.opinions', {
      count: answer?.votes ?? props.community!.identifications.length,
    });
  return [
    ...(agreeing.length || !opposing.length ? [t('inaturalist.community.agreeing', { count: agreeing.length })] : []),
    ...(opposing.length ? [t('inaturalist.community.opposing', { count: opposing.length })] : []),
  ].join(', ');
});

// Those who see another species first: they are what is to be looked at. The rest is on iNaturalist.
const SHOWN = 4;
const people = computed(() => {
  const { opposing } = opinion.value!;
  return [...opposing, ...props.community!.identifications.filter(item => !opposing.includes(item))];
});
const shown = computed(() => people.value.slice(0, SHOWN));
const hidden = computed(() => people.value.length - shown.value.length);

const removing = ref(false);
const askRemoval = async () => {
  if (removing.value) await props.remove?.();
  else removing.value = true;
};
</script>
