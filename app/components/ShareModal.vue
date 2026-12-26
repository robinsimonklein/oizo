<template>
  <ResponsiveModal v-model:open="open" :title="title" :description="t('share.description')">
    <template #body>
      <div class="space-y-6">
        <section v-if="shares?.length" class="space-y-2">
          <h3 class="text-muted text-xs font-medium">{{ t('share.links') }}</h3>
          <ul class="divide-default border-default divide-y rounded-lg border">
            <li v-for="share in shares" :key="share.id">
              <ShareRow :share="share" @revoked="refresh()" />
            </li>
          </ul>
        </section>
        <UAlert v-else-if="error" color="error" variant="subtle" :title="t('share.loadFailed')" />

        <UForm :state="form" class="space-y-4" @submit="create">
          <UFormField :label="t('share.placeLabel')" :hint="t('share.placeLabelHint')" name="placeLabel">
            <UInput
              v-model="form.placeLabel"
              :placeholder="t('share.placeLabelPlaceholder')"
              :maxlength="80"
              class="w-full"
            />
          </UFormField>
          <USwitch v-model="form.showTimes" :label="t('share.showTimes')" :description="t('share.showTimesHint')" />
          <USwitch v-if="'siteId' in target" v-model="form.showLive" :label="t('share.showLive')" />
          <UFormField :label="t('share.expiry')" name="expiry">
            <USelect v-model="form.expiry" :items="expiryItems" class="w-full" />
          </UFormField>
          <UButton type="submit" :label="t('share.create')" icon="i-ph-link" block loading-auto />
        </UForm>
      </div>
    </template>
  </ResponsiveModal>
</template>

<script setup lang="ts">
const props = defineProps<{
  /** What to share: a visit, or a site (administrators). */
  target: { visitId: number } | { siteId: number; name: string };
}>();
const open = defineModel<boolean>('open', { default: false });

const t = useTranslate();
const toast = useToast();
const { copyShare } = useShareLink();

const title = computed(() =>
  'siteId' in props.target ? t('share.siteTitle', { name: props.target.name }) : t('share.visitTitle'),
);

const query = computed(() =>
  'siteId' in props.target ? { site: props.target.siteId } : { visit: props.target.visitId },
);
const {
  data: shares,
  error,
  refresh,
  execute,
} = useFetch<Share[]>('/api/shares', { query, server: false, immediate: false, watch: false });
watch(open, value => value && execute(), { immediate: true });

// Private by default: the times are shown, the camera's live image is not, the place is left to fill.
const form = reactive({ placeLabel: '', showTimes: true, showLive: false, expiry: 'never' as ShareExpiry });
const expiryItems = computed(() => SHARE_EXPIRIES.map(value => ({ label: t(`share.expiries.${value}`), value })));

const create = async () => {
  try {
    const share = await $fetch<Share>('/api/shares', { method: 'POST', body: { ...props.target, ...form } });
    const copied = await copyShare(share);
    toast.add({ title: t(copied ? 'share.created' : 'share.createdNotCopied'), color: 'success' });
    await refresh();
  } catch (failure) {
    const data = (failure as { data?: { message?: string } }).data;
    toast.add({ title: data?.message ?? t('common.error'), color: 'error' });
  }
};
</script>
