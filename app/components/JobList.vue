<template>
  <section v-if="state" class="border-default rounded-lg border p-4">
    <h2 class="text-highlighted text-sm font-medium">{{ t('jobs.title') }}</h2>
    <ul class="divide-default mt-2 divide-y">
      <li v-for="job in state.jobs" :key="job.name" class="flex items-start gap-3 py-2 text-sm">
        <UIcon :name="look(job).icon" :class="look(job).class" class="mt-0.5 size-4 shrink-0" />
        <div class="min-w-0 grow">
          <p class="text-default">
            {{ t(`jobs.name.${job.name}`) }}
            <span v-if="job.name === 'identify' && state.queue" class="text-muted">
              · {{ t('jobs.waiting', { count: state.queue }) }}
            </span>
          </p>
          <p v-if="job.last?.error" class="text-error break-words">{{ job.last.error }}</p>
        </div>
        <p class="text-muted shrink-0 text-right tabular-nums">
          <template v-if="job.running">{{ t('jobs.running') }}</template>
          <template v-else-if="job.last">
            <TimeOfDay :at="job.last.at" /> · {{ t('jobs.seconds', { value: seconds(job.last.duration) }) }}
          </template>
          <template v-else>{{ t('jobs.notYet') }}</template>
        </p>
      </li>
    </ul>
  </section>
</template>

<script setup lang="ts">
// What the application does by itself, followed live.
const t = useTranslate();
const { intlLocale } = useFormat();
const { data: state, refresh } = useFetch<JobsState>('/api/jobs', { key: 'jobs', server: false });
// The identification queue moves with the visits.
useEvents(['jobs', 'visits'], () => refresh());

const look = (job: JobStatus) => {
  if (job.running) return { icon: 'i-ph-spinner', class: 'text-primary animate-spin' };
  if (!job.last) return { icon: 'i-ph-clock', class: 'text-dimmed' };
  return job.last.error
    ? { icon: 'i-ph-warning-circle', class: 'text-error' }
    : { icon: 'i-ph-check-circle', class: 'text-success' };
};

const seconds = (duration: number) =>
  new Intl.NumberFormat(intlLocale.value, { maximumFractionDigits: 1 }).format(duration / 1000);
</script>
