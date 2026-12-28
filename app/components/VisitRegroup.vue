<template>
  <div class="space-y-4">
    <div class="flex items-center justify-between gap-4 text-sm">
      <div>
        <h3 class="text-highlighted font-medium">{{ t('settings.identification.regroupTitle') }}</h3>
        <p class="text-muted">{{ t('settings.identification.regroupHint') }}</p>
      </div>
      <UButton
        :label="t('settings.identification.compare')"
        color="neutral"
        variant="outline"
        class="shrink-0"
        loading-auto
        @click="compare"
      />
    </div>

    <template v-if="preview">
      <div v-for="site in preview" :key="site.siteId" class="space-y-2">
        <h3 class="text-highlighted text-sm font-medium">{{ site.name }} · {{ formatSeconds(site.gapSeconds) }}</h3>
        <p class="text-sm">
          {{
            t('settings.identification.regroupSummary', {
              before: site.visits,
              after: site.regrouped,
              unchanged: site.unchanged,
            })
          }}
          <template v-if="site.locked">
            {{ t('settings.identification.regroupLocked', { count: site.locked }) }}
          </template>
        </p>
        <ul v-if="site.changes.length" class="divide-default divide-y text-sm">
          <li
            v-for="change in site.changes"
            :key="String(change.startedAt)"
            class="flex flex-wrap items-baseline justify-between gap-x-4 py-1.5"
          >
            <span class="tabular-nums">
              <ShortDay :at="change.startedAt" /> · <TimeOfDay :at="change.startedAt" /> →
              <TimeOfDay :at="change.endedAt" />
            </span>
            <span class="text-muted">
              <template v-for="(visitId, index) in change.before" :key="visitId ?? 'none'">
                <template v-if="index">, </template>
                <ULink v-if="visitId !== null" :to="`/visits/${visitId}`" class="text-highlighted">
                  #{{ visitId }}
                </ULink>
                <template v-else>{{ t('settings.identification.noVisit') }}</template>
              </template>
              → {{ t('settings.identification.visitCount', { count: change.after }) }}
            </span>
          </li>
        </ul>
      </div>

      <p v-if="!changed" class="text-muted text-sm">{{ t('settings.identification.nothingToRegroup') }}</p>
      <UButton
        v-else
        :label="t('settings.identification.apply')"
        color="warning"
        icon="i-ph-shuffle"
        loading-auto
        @click="apply"
      />
    </template>
  </div>
</template>

<script setup lang="ts">
// Replays the saved rules over the past visits: what would change first, then for good.
const t = useTranslate();
const toast = useToast();
const { intlLocale } = useFormat();
const formatSeconds = (value: number) =>
  new Intl.NumberFormat(intlLocale.value, { style: 'unit', unit: 'second', unitDisplay: 'short' }).format(value);

const preview = ref<RegroupSite[] | null>(null);
const changed = computed(() => preview.value?.some(site => site.changes.length) ?? false);

const compare = async () => {
  try {
    preview.value = await $fetch<RegroupSite[]>('/api/settings/regroup');
  } catch {
    toast.add({ title: t('settings.identification.regroupFailed'), color: 'error' });
  }
};

const apply = async () => {
  try {
    await $fetch('/api/settings/regroup', { method: 'POST' });
    toast.add({ title: t('settings.identification.regrouped'), color: 'success' });
    preview.value = await $fetch<RegroupSite[]>('/api/settings/regroup');
  } catch {
    toast.add({ title: t('settings.identification.regroupFailed'), color: 'error' });
  }
};
</script>
