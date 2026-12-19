<template>
  <component
    :is="base ? 'div' : NuxtLink"
    :to="base ? undefined : `/species/${id}`"
    class="group block text-center"
    :aria-current="active ? 'page' : undefined"
  >
    <div class="relative">
      <div
        class="overflow-hidden rounded-full ring-offset-2 ring-offset-(--ui-bg)"
        :class="{ 'ring-primary ring-2': active }"
      >
        <VisitThumbnail
          :detection-id="coverId"
          :base="base"
          fill
          class="transition-transform"
          :class="{ 'group-hover:scale-105': !base }"
        />
      </div>
      <UBadge v-if="isNew" :label="t('stats.new')" size="sm" class="absolute top-0 left-0" />
      <!-- Only an uncommon or rare species in its sector is marked; out of season if it is common there the rest of the year. -->
      <UBadge
        v-if="rarity && rarity.level !== 'common'"
        :label="t(rarity.outOfSeason ? 'rarity.outOfSeason' : `rarity.${rarity.level}`)"
        :color="RARITY_COLORS[rarity.level]"
        size="sm"
        class="absolute -bottom-1 left-1/2 -translate-x-1/2 whitespace-nowrap"
        data-rarity
      />
    </div>
    <p class="text-highlighted mt-2 line-clamp-2 text-sm leading-tight font-medium" :title="name">
      <span v-if="color" class="me-1 inline-block size-2 rounded-full" :style="{ background: color }" />{{ name }}
    </p>
    <p class="text-muted mt-0.5 text-xs"><slot /></p>
  </component>
</template>

<script setup lang="ts">
// A species as a round portrait, its name under it and a line of its own (visits, last seen…).
defineProps<{
  id: number;
  name: string;
  coverId: string | null;
  /** Its color in the charts next to it, as a dot before the name. */
  color?: string;
  /** Seen for the very first time. */
  isNew?: boolean;
  /** How common it is in the sector of its sites, over the year or on a day. */
  rarity?: (SpeciesRarity & { outOfSeason?: boolean }) | null;
  /** The species whose page is open. */
  active?: boolean;
  /** Through a shared link (`/api/public/<token>`): its images asked for there, and no page to lead to. */
  base?: string;
}>();

const t = useTranslate();
const NuxtLink = resolveComponent('NuxtLink');
</script>
