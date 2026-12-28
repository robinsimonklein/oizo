<template>
  <section class="space-y-2">
    <h2 class="text-muted text-sm font-medium">
      {{ t('integrations.inaturalist.sent', { count: observations.total }) }}
    </h2>
    <p v-if="!observations.latest.length" class="text-muted text-sm">{{ t('integrations.inaturalist.howToSend') }}</p>
    <ul v-else class="divide-default border-default divide-y overflow-hidden rounded-lg border">
      <li v-for="item in observations.latest" :key="item.observationId">
        <ULink
          :to="item.url"
          target="_blank"
          class="hover:bg-elevated active:bg-elevated outline-primary/25 flex items-center gap-3 px-3.5 py-2.5 -outline-offset-3 focus-visible:outline-3"
        >
          <img
            v-if="item.detectionId"
            :src="`/api/detections/${item.detectionId}/crop.jpg?w=160&f=webp`"
            alt=""
            class="bg-elevated size-12 shrink-0 rounded-md object-cover"
          />
          <span v-else class="bg-elevated size-12 shrink-0 rounded-md" />
          <span class="min-w-0 grow">
            <span class="text-highlighted block font-medium">{{ item.name }}</span>
            <span class="text-muted block text-[0.8125rem]">{{ formatShortDay(item.sentAt) }}</span>
          </span>
          <UIcon name="i-ph-arrow-square-out" class="text-dimmed size-4 shrink-0" />
        </ULink>
      </li>
    </ul>
  </section>
</template>

<script setup lang="ts">
// The latest birds sent to iNaturalist, each leading to its observation there.
defineProps<{ observations: InaturalistStatus['observations'] }>();
const t = useTranslate();
const { formatShortDay } = useFormat();
</script>
