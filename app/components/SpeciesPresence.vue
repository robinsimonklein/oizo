<template>
  <figure class="space-y-2">
    <!-- One bar a month, as tall as the species is seen then compared with its best month, colored by its level. -->
    <div class="grid h-16 grid-cols-12 items-end gap-1" role="list">
      <UTooltip v-for="item in bars" :key="item.month" :text="item.label">
        <div class="flex h-full items-end" role="listitem" :aria-label="item.label" data-month>
          <div
            v-if="item.presence"
            class="w-full rounded-sm"
            :class="BAR_CLASS[item.presence.level]"
            :style="{ height: `${item.height}%` }"
          />
          <div v-else class="border-default h-full w-full rounded-sm border border-dashed" />
        </div>
      </UTooltip>
    </div>
    <div class="text-muted grid grid-cols-12 gap-1 text-center text-xs">
      <span v-for="item in bars" :key="item.month" :class="{ 'text-highlighted font-medium': item.current }">
        {{ item.initial }}
      </span>
    </div>
    <figcaption class="text-muted flex flex-wrap gap-x-3 gap-y-1 text-xs">
      <span v-for="level in LEVELS" :key="level" class="flex items-center gap-1.5">
        <span class="size-2.5 rounded-sm" :class="BAR_CLASS[level]" />{{ t(`rarity.${level}`) }}
      </span>
    </figcaption>
  </figure>
</template>

<script setup lang="ts">
// A species' presence in a site's sector month by month (`MonthPresence`), the current month marked.
const props = defineProps<{ months: MonthPresence[] }>();

const t = useTranslate();
const { intlLocale } = useFormat();

const LEVELS: RarityLevel[] = ['common', 'uncommon', 'rare'];
const BAR_CLASS: Record<RarityLevel, string> = {
  common: 'bg-primary',
  uncommon: 'bg-primary/45',
  rare: 'bg-accented',
};
// Even a month where it is barely seen keeps a sliver, apart from the months where it is never seen.
const MIN_HEIGHT = 6;

const bars = computed(() => {
  const best = Math.max(0, ...props.months.map(item => item?.share ?? 0));
  const names = new Intl.DateTimeFormat(intlLocale.value, { month: 'long' });
  const initials = new Intl.DateTimeFormat(intlLocale.value, { month: 'narrow' });
  const now = new Date().getMonth();
  return props.months.map((presence, month) => {
    const day = new Date(2026, month, 15);
    const name = names.format(day);
    return {
      month,
      presence,
      initial: initials.format(day),
      current: month === now,
      height: presence && best ? Math.max(presence.share > 0 ? MIN_HEIGHT : 2, (presence.share / best) * 100) : 0,
      label: `${name.charAt(0).toUpperCase()}${name.slice(1)} · ${presence ? t(`rarity.${presence.level}`) : t('rarity.noData')}`,
    };
  });
});
</script>
