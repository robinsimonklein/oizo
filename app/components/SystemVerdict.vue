<template>
  <div v-if="problems.length" class="space-y-2">
    <h2 class="text-highlighted flex items-center gap-2 text-lg font-semibold">
      <UIcon name="i-ph-warning-circle" class="text-warning size-6 shrink-0" />
      {{ t('system.problems') }}
    </h2>
    <ul class="divide-default border-default divide-y overflow-hidden rounded-lg border">
      <li v-for="problem in problems" :key="problem.key">
        <NuxtLink
          :to="problem.to"
          class="hover:bg-elevated active:bg-elevated outline-primary/25 flex min-h-12 items-center gap-3 px-3.5 py-2 text-[0.9375rem] -outline-offset-3 focus-visible:outline-3"
        >
          <span class="min-w-0 grow break-words">
            <span class="text-highlighted">{{ problem.label }}</span>
            <span v-if="problem.detail" class="text-muted block text-sm">{{ problem.detail }}</span>
          </span>
          <UIcon name="i-ph-caret-right" class="text-dimmed size-4 shrink-0" />
        </NuxtLink>
      </li>
    </ul>
  </div>
  <p v-else-if="complete && connecting" class="text-muted flex items-center gap-2 text-lg">
    <UIcon name="i-ph-spinner" class="size-6 shrink-0" />
    {{ t('broker.connecting') }}
  </p>
  <p v-else-if="complete" class="text-highlighted flex items-center gap-2 text-lg font-semibold">
    <UIcon name="i-ph-check-circle" class="text-success size-6 shrink-0" />
    {{ t('system.allGood') }}
  </p>
  <USkeleton v-else-if="!statusError" class="h-7 w-48" />
</template>

<script setup lang="ts">
// Whether everything works, in one line; otherwise what does not, each with the page that says more.
const props = defineProps<{ devices: Device[]; jobs: JobsState | undefined }>();

const t = useTranslate();
const { formatList, formatPercent, formatTemperature } = useFormat();
const cameras = useCameras();
const {
  data: status,
  error: statusError,
  refresh,
} = useFetch<AppStatus>('/api/status', { key: 'status', server: false });
useEvents(['status'], () => refresh());
// Frigate going silent is not an event.
useRefresh(refresh, 60_000);

// Nothing is said to work before everything has been read.
const complete = computed(() => !!props.jobs && !!status.value && !statusError.value);
const connecting = computed(() => status.value?.broker.state === 'connecting');
// Without Frigate, its machine and its cameras are silent too: only the cause is said.
const withoutFrigate = computed(() => !!status.value && !status.value.frigate?.ok);

const failedJobs = computed(() =>
  (props.jobs?.jobs ?? []).filter(job => !job.needs && job.last?.error).map(job => t(`jobs.name.${job.name}`)),
);

type Problem = { key: string; label: string; detail?: string; to: string };

const problems = computed((): Problem[] => [
  // First, what everything else depends on.
  ...(status.value ? connectionProblems(status.value) : []).map(({ id, error }) => ({
    key: id,
    label: t(`system.problem.${id}`),
    detail: id === 'frigateOff' || id === 'brokerOff' ? t(`system.problem.${id}Hint`) : error,
    to: '/settings/frigate',
  })),
  ...(status.value && !status.value.model.present
    ? [
        {
          key: 'model',
          label: t('settings.identification.noModel'),
          detail: status.value.storage.modelLost ?? undefined,
          to: '/settings/identification',
        },
      ]
    : []),
  ...props.devices.flatMap(device =>
    deviceProblems(device)
      .filter(({ id }) => !(id === 'offline' && device.kind === 'frigate' && withoutFrigate.value))
      .map(problem => ({
        key: `${device.id}|${problem.id}`,
        label: t(`system.problem.${problem.id}`, {
          name: device.name,
          value:
            problem.id === 'offline'
              ? ''
              : problem.id === 'temperature'
                ? formatTemperature(problem.value)
                : formatPercent(problem.value / 100),
        }),
        to: `/settings/system/devices/${encodeURIComponent(device.id)}`,
      })),
  ),
  ...cameras.value
    .filter(camera => camera.online === false && !withoutFrigate.value)
    .map(camera => ({
      key: `camera|${camera.id}`,
      label: t('system.problem.camera', { name: camera.site }),
      to: `/settings/sites/${camera.siteId}`,
    })),
  ...(status.value?.storage.problems ?? []).map(label => ({
    key: label,
    label,
    to: '/settings/system/devices/oizo',
  })),
  // On one line: when Frigate stops, half of them fail.
  ...(failedJobs.value.length
    ? [
        {
          key: 'jobs',
          label: t('system.problem.jobs', { count: failedJobs.value.length, names: formatList(failedJobs.value) }),
          to: '/settings/system/jobs',
        },
      ]
    : []),
]);
</script>
