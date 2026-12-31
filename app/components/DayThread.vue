<template>
  <ol class="detail:max-w-xl" data-thread>
    <li v-for="(entry, index) in entries" :key="keyOf(entry)" class="flex gap-2.5">
      <TimeOfDay
        :at="entry.kind === 'sunrise' ? entry.at : entry.visits[0]!.startedAt"
        class="text-muted w-10 shrink-0 text-[0.8125rem] leading-5 tabular-nums"
      />
      <!-- The dot of the entry, and the line down to the next one. -->
      <span class="flex w-2.5 shrink-0 flex-col items-center pt-1.5" aria-hidden="true">
        <span
          class="size-2 shrink-0 rounded-full"
          :class="
            entry.kind === 'sunrise'
              ? 'bg-(--sun)'
              : entry.live
                ? 'border-primary animate-pulse border-2'
                : 'bg-primary'
          "
        />
        <span v-if="index < entries.length - 1" class="mt-1 -mb-1.5 w-px grow bg-(--ui-border)" />
      </span>

      <div class="min-w-0 grow" :class="{ 'pb-5': index < entries.length - 1 }">
        <p v-if="entry.kind === 'sunrise'" class="flex items-center gap-1.5 text-sm">
          <UIcon name="i-ph-sun-horizon" class="size-4.5 shrink-0 text-(--sun-low)" />
          {{ t('today.conditions.sunrise') }}
        </p>

        <VisitHighlight v-else-if="entry.highlight" :visit="entry.visits[0]!" :reason="entry.highlight" :site="site" />

        <!-- Close passages of one species: a photo of each of the latest, leading to its own visit. -->
        <template v-else-if="entry.visits.length > 1">
          <NuxtLink :to="`/visits/${entry.visits[0]!.id}`" class="block">
            <ThreadLabel :visit="entry.visits[0]!">
              {{ t('today.passages', { count: entry.visits.length, time: timeOf(entry.visits.at(-1)!) }) }}
              <template v-if="site"> · {{ entry.visits[0]!.site }}</template>
            </ThreadLabel>
          </NuxtLink>
          <div class="detail:max-w-none mt-2 grid max-w-md grid-cols-3 gap-1.5">
            <NuxtLink
              v-for="visit in entry.visits.slice(0, MOST_PHOTOS)"
              :key="visit.id"
              :to="`/visits/${visit.id}`"
              :aria-label="timeOf(visit)"
              class="group block overflow-hidden rounded-lg"
            >
              <VisitThumbnail
                :detection-id="visitCover(visit)"
                scene
                class="transition-transform group-hover:scale-105"
              />
            </NuxtLink>
          </div>
        </template>

        <NuxtLink
          v-else
          :to="`/visits/${entry.visits[0]!.id}`"
          class="group flex items-start justify-between gap-3"
          :data-live="entry.live || undefined"
        >
          <ThreadLabel :visit="entry.visits[0]!">
            <template v-if="entry.first && !entry.live">{{ t('today.firstOfDay') }} · </template>
            <template v-if="entry.visits[0]!.endedAt">
              {{ formatDuration(entry.visits[0]!.startedAt, entry.visits[0]!.endedAt) }}
              <template v-if="site"> · </template>
            </template>
            <template v-if="site">{{ entry.visits[0]!.site }}</template>
          </ThreadLabel>
          <span v-if="entry.live" class="text-primary shrink-0 text-[0.8125rem] leading-5 font-medium">
            {{ t('today.now') }}
          </span>
          <div v-else class="w-21 shrink-0 overflow-hidden rounded-lg">
            <VisitThumbnail
              :detection-id="visitCover(entry.visits[0]!)"
              scene
              class="transition-transform group-hover:scale-105"
            />
          </div>
        </NuxtLink>
      </div>
    </li>
  </ol>
</template>

<script setup lang="ts">
// A day as a thread, newest first (`dayThread`): each entry leads to its visit.
defineProps<{ entries: ThreadEntry<Visit>[]; /** Names the site, when several are shown. */ site?: boolean }>();

const MOST_PHOTOS = 3;

const t = useTranslate();
const { formatDuration, formatTime } = useFormat();
const timeOf = (visit: Visit) => formatTime(visit.startedAt);
// The oldest visit of a group: it stays the same as the group grows.
const keyOf = (entry: ThreadEntry<Visit>) => (entry.kind === 'sunrise' ? 'sunrise' : entry.visits.at(-1)!.id);
</script>
