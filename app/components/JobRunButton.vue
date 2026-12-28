<template>
  <UButton
    :label="retry ? t('jobs.retry') : t('jobs.run')"
    :icon="retry ? 'i-ph-arrow-clockwise' : 'i-ph-play'"
    color="neutral"
    variant="outline"
    class="max-md:min-h-11"
    :loading="job.running || starting"
    @click="run"
  />
</template>

<script setup lang="ts">
// Starts a background job without waiting for its turn, or tries again one that failed.
const props = defineProps<{ job: JobStatus; retry?: boolean }>();
const emit = defineEmits<{ started: [] }>();

const t = useTranslate();
const toast = useToast();

const starting = ref(false);
const run = async () => {
  starting.value = true;
  try {
    const { started } = await $fetch<{ started: boolean }>(`/api/jobs/${props.job.name}/run`, {
      method: 'POST',
      body: { retry: !!props.retry },
    });
    // The page was out of date: it is read again below.
    if (!started) toast.add({ title: t('jobs.outdated') });
    emit('started');
  } catch (error) {
    toast.add({ title: errorText(error) ?? t('common.error'), color: 'error' });
  } finally {
    starting.value = false;
  }
};
</script>
