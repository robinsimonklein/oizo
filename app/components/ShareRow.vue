<template>
  <div class="flex items-center gap-2 px-3 py-2" :class="{ 'opacity-60': share.expired }">
    <div class="min-w-0 grow">
      <p v-if="withTarget" class="text-highlighted truncate text-sm font-medium">
        {{ share.target }}
        <span v-if="share.targetAt" class="text-muted font-normal"> · <ShortDay :at="share.targetAt" /></span>
      </p>
      <p class="text-muted truncate font-mono text-xs">{{ url }}</p>
      <p class="text-muted flex flex-wrap gap-x-2 text-xs">
        <span>{{ t('share.views', { count: share.views }) }}</span>
        <span v-if="share.expired" class="text-error">{{ t('share.expired') }}</span>
        <span v-else-if="share.expiresAt">
          {{ t('share.expires', { date: formatShortDay(share.expiresAt) }) }}
        </span>
        <span v-if="share.placeLabel" class="flex items-center gap-0.5">
          <UIcon name="i-ph-map-pin" class="size-3" />{{ share.placeLabel }}
        </span>
        <span v-if="!share.showTimes">{{ t('share.timesHidden') }}</span>
        <span v-if="share.showLive">{{ t('share.live') }}</span>
      </p>
    </div>
    <UTooltip :text="t('share.copy')">
      <UButton
        icon="i-ph-copy"
        color="neutral"
        variant="ghost"
        :aria-label="t('share.copy')"
        :disabled="share.expired"
        @click="copy"
      />
    </UTooltip>
    <UTooltip v-if="canSend" :text="t('share.send')">
      <UButton
        :icon="shareIcon()"
        color="neutral"
        variant="ghost"
        :aria-label="t('share.send')"
        :disabled="share.expired"
        @click="send"
      />
    </UTooltip>
    <UTooltip :text="t('share.open')">
      <UButton
        :to="url"
        target="_blank"
        icon="i-ph-arrow-square-out"
        color="neutral"
        variant="ghost"
        :aria-label="t('share.open')"
      />
    </UTooltip>
    <UTooltip v-if="mayRevoke" :text="t('share.revoke')">
      <UButton
        icon="i-ph-link-break"
        color="error"
        variant="ghost"
        :aria-label="t('share.revoke')"
        loading-auto
        @click="revoke"
      />
    </UTooltip>
  </div>
</template>

<script setup lang="ts">
const props = defineProps<{
  share: Share;
  /** Names what the link shares (in the list of all links). */
  withTarget?: boolean;
}>();
const emit = defineEmits<{ revoked: [] }>();

const t = useTranslate();
const toast = useToast();
const { formatShortDay } = useFormat();
const { shareUrl, copyShare } = useShareLink();

const { user, mayEdit } = useUserSession();
const mayRevoke = computed(() => mayEdit.value || props.share.createdBy === user.value?.id);

const url = computed(() => shareUrl(props.share));
// Known in the browser only: the button appears once the page is there.
const canSend = ref(false);
onMounted(() => (canSend.value = typeof navigator.share === 'function'));

const copy = async () => {
  if (await copyShare(props.share)) toast.add({ title: t('share.copied'), color: 'success' });
};
const send = () => navigator.share({ url: url.value }).catch(() => {});

const revoke = async () => {
  try {
    await $fetch(`/api/shares/${props.share.id}`, { method: 'DELETE' });
    toast.add({ title: t('share.revoked'), color: 'success' });
    emit('revoked');
  } catch (failure) {
    const data = (failure as { data?: { message?: string } }).data;
    toast.add({ title: data?.message ?? t('common.error'), color: 'error' });
  }
};
</script>
