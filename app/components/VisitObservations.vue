<template>
  <ul class="card-list overflow-hidden">
    <li v-for="item in observations" :key="item.observationId">
      <ULink
        :to="item.url"
        target="_blank"
        class="hover:bg-elevated active:bg-elevated outline-primary/25 flex items-center gap-3 px-3.5 py-2.5 -outline-offset-3 focus-visible:outline-3"
      >
        <IntegrationLogo provider="inaturalist" />
        <span class="min-w-0 grow">
          <span class="text-highlighted block font-medium">{{ t('visit.onInaturalist') }}</span>
          <span class="text-muted block truncate text-[0.8125rem]">
            {{ details(item) }}
          </span>
        </span>
        <UIcon name="i-ph-arrow-square-out" class="text-dimmed size-4 shrink-0" />
      </ULink>
    </li>
  </ul>
</template>

<script setup lang="ts">
// The birds of a visit published on iNaturalist, each leading to its observation there.
const props = defineProps<{
  observations: VisitObservation[];
  /** Says which species each is: the visit has several. */
  named?: boolean;
}>();
const t = useTranslate();
const { formatShortDay } = useFormat();

const details = ({ name, sentAt, projects }: VisitObservation) =>
  [...(props.named ? [name] : []), formatShortDay(sentAt), ...projects.map(project => project.title)].join(' · ');
</script>
