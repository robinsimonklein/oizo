<template>
  <div class="space-y-7">
    <section v-if="failing.length" class="space-y-2">
      <h2 class="text-muted px-3.5 text-xs font-medium">{{ t('jobs.toFix') }}</h2>
      <ul class="space-y-3">
        <li
          v-for="job in failing"
          :key="job.name"
          class="flex gap-3 rounded-lg border p-3.5"
          :class="job.last?.error ? 'border-error/40 bg-error/5' : 'border-warning/40 bg-warning/5'"
        >
          <UIcon
            name="i-ph-warning-circle"
            class="mt-0.5 size-5 shrink-0"
            :class="job.last?.error ? 'text-error' : 'text-warning'"
          />
          <div class="min-w-0 grow space-y-1">
            <p class="text-highlighted text-[0.9375rem] font-medium">{{ t(`jobs.name.${job.name}`) }}</p>
            <p v-if="job.last?.error" class="text-error text-sm wrap-anywhere">{{ job.last.error }}</p>
            <p v-if="job.abandoned" class="text-default text-sm">
              {{ t('jobs.abandoned', { count: job.abandoned }) }}
            </p>
            <p v-if="job.last?.error" class="text-muted text-sm">
              {{ t(`jobs.impact.${job.name}`) }}
              <i18n-t v-if="job.next" keypath="jobs.next" tag="span" scope="global">
                <template #time><TimeOfDay :at="job.next" /></template>
              </i18n-t>
            </p>
            <JobRunButton v-if="runnable(job)" :job="job" retry class="mt-2" @started="emit('started')" />
          </div>
        </li>
      </ul>
    </section>

    <section v-if="fine.length" class="space-y-2">
      <h2 class="text-muted px-3.5 text-xs font-medium">{{ t('jobs.fine') }}</h2>
      <ul class="divide-default border-default divide-y overflow-hidden rounded-lg border">
        <li v-for="job in fine" :key="job.name">
          <button
            type="button"
            class="hover:bg-elevated active:bg-elevated outline-primary/25 flex min-h-12 w-full cursor-pointer items-start gap-3 px-3.5 py-2.5 text-start -outline-offset-3 focus-visible:outline-3"
            :aria-expanded="unfolded === job.name"
            :aria-controls="`job-${job.name}`"
            @click="unfolded = unfolded === job.name ? undefined : job.name"
          >
            <UIcon :name="look(job).icon" :class="look(job).class" class="mt-0.5 size-5 shrink-0" />
            <span class="min-w-0 grow">
              <span class="text-highlighted block text-[0.9375rem] font-medium">{{ t(`jobs.name.${job.name}`) }}</span>
              <span class="text-muted block text-[0.8125rem]">{{ t(`jobs.about.${job.name}`) }}</span>
              <span v-if="job.retrying" class="text-default block text-[0.8125rem]">
                {{ t('jobs.retrying', { count: job.retrying }) }}
              </span>
              <span v-if="job.name === 'identify' && state.queue" class="text-default block text-[0.8125rem]">
                {{ t('jobs.waiting', { count: state.queue }) }}
              </span>
            </span>
            <span class="text-muted shrink-0 text-sm tabular-nums">
              <template v-if="job.running">{{ t('jobs.running') }}</template>
              <TimeOfDay v-else-if="job.last" :at="job.last.at" />
              <template v-else>{{ t('jobs.notYet') }}</template>
            </span>
            <UIcon
              name="i-ph-caret-down"
              class="text-dimmed mt-0.5 size-4 shrink-0 transition-transform"
              :class="{ 'rotate-180': unfolded === job.name }"
            />
          </button>
          <div v-if="unfolded === job.name" :id="`job-${job.name}`" class="space-y-3 ps-11.5 pe-3.5 pt-2.5 pb-3.5">
            <dl class="space-y-2 text-sm">
              <div class="flex justify-between gap-4">
                <dt class="text-muted">{{ t('jobs.frequency') }}</dt>
                <dd class="text-end">{{ frequency(job.name) }}</dd>
              </div>
              <div v-if="job.last" class="flex justify-between gap-4">
                <dt class="text-muted">{{ t('jobs.last') }}</dt>
                <dd class="text-end tabular-nums">
                  <TimeOfDay :at="job.last.at" seconds /> ·
                  {{ t('jobs.seconds', { value: formatNumber(job.last.duration / 1000, 1) }) }}
                </dd>
              </div>
              <!-- Gone well since: what went wrong is still worth knowing. -->
              <div v-if="job.lastFailure">
                <div class="flex justify-between gap-4">
                  <dt class="text-muted">{{ t('jobs.lastFailure') }}</dt>
                  <dd class="text-end tabular-nums">
                    <NuxtTime
                      :datetime="job.lastFailure.at"
                      :locale="intlLocale"
                      weekday="short"
                      hour="2-digit"
                      minute="2-digit"
                    />
                  </dd>
                </div>
                <dd class="text-muted wrap-anywhere">{{ job.lastFailure.error }}</dd>
              </div>
            </dl>
            <JobRunButton v-if="runnable(job)" :job="job" @started="emit('started')" />
          </div>
        </li>
      </ul>
    </section>

    <section v-if="unused.length" class="space-y-2">
      <h2 class="text-muted px-3.5 text-xs font-medium">{{ t('jobs.unused') }}</h2>
      <ul class="divide-default border-default divide-y rounded-lg border">
        <li v-for="job in unused" :key="job.name" class="flex items-start gap-3 px-3.5 py-2.5">
          <UIcon name="i-ph-minus-circle" class="text-dimmed mt-0.5 size-5 shrink-0" />
          <div class="min-w-0">
            <p class="text-highlighted text-[0.9375rem] font-medium">{{ t(`jobs.name.${job.name}`) }}</p>
            <p class="text-muted text-[0.8125rem]">{{ t(`jobs.needs.${job.needs}`) }}</p>
          </div>
        </li>
      </ul>
    </section>
  </div>
</template>

<script setup lang="ts">
// What the application does by itself: what fails first, and why, then what goes well, then what is not used.
const props = defineProps<{ state: JobsState }>();
const emit = defineEmits<{ started: [] }>();
const t = useTranslate();
const { formatNumber, intlLocale } = useFormat();

const unused = computed(() => props.state.jobs.filter(job => job.needs));
// Until its new run has ended, a job that failed stays where its button was pressed.
const isToFix = (job: JobStatus) => !!job.last?.error || job.abandoned > 0;
const failing = computed(() => props.state.jobs.filter(job => !job.needs && isToFix(job)));
const fine = computed(() => props.state.jobs.filter(job => !job.needs && !isToFix(job)));

const unfolded = ref<JobName>();
const runnable = (job: JobStatus) => RUNNABLE_JOBS.includes(job.name);

const look = (job: JobStatus) => {
  if (job.running) return { icon: 'i-ph-spinner', class: 'text-primary animate-spin' };
  return job.last ? { icon: 'i-ph-check-circle', class: 'text-success' } : { icon: 'i-ph-clock', class: 'text-dimmed' };
};

const frequency = (name: JobName) => {
  const minutes = JOB_MINUTES[name];
  if (minutes === null) return t('jobs.every.connection');
  if (minutes >= 24 * 60) return t('jobs.every.night');
  if (minutes >= 60) return t('jobs.every.hour');
  return t('jobs.every.minutes', { count: minutes });
};
</script>
