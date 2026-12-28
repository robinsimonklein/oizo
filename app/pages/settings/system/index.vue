<template>
  <UDashboardPanel id="settings-system">
    <template #header>
      <AppNavbar :title="t('nav.system')" back="/settings" />
    </template>

    <template #body>
      <UAlert v-if="error" color="error" variant="subtle" :title="t('system.loadFailed')" />
      <div v-else-if="devices" class="w-full max-w-4xl space-y-6">
        <SystemVerdict :devices="devices" :jobs="jobs" />

        <div class="detail:grid-cols-2 grid items-start gap-4">
          <DeviceCard v-for="device in devices" :key="device.id" :device="device" />

          <SystemCard v-if="jobs" to="/settings/system/jobs" icon="i-ph-clock" :title="t('jobs.title')">
            <span v-if="failing" class="text-warning">{{ t('jobs.failing', { count: failing }) }}</span>
            <template v-else-if="jobs.queue">{{ t('jobs.waiting', { count: jobs.queue }) }}</template>
            <i18n-t v-else-if="lastRun" keypath="jobs.lastRun" scope="global" tag="span">
              <template #time><TimeOfDay :at="lastRun" /></template>
            </i18n-t>
            <template v-else>{{ t('jobs.notYet') }}</template>
          </SystemCard>
        </div>

        <!-- For who has not found out yet that other machines can be there. -->
        <UCollapsible v-if="!hasAgent" v-model:open="helpOpen">
          <UButton
            :label="t('system.addDevice')"
            icon="i-ph-plus"
            :trailing-icon="helpOpen ? 'i-ph-caret-up' : 'i-ph-caret-down'"
            color="neutral"
            variant="link"
            class="px-0"
          />
          <template #content>
            <p class="text-muted max-w-2xl pt-1 text-sm">
              {{ t('system.addDeviceHint', { topic }) }}
            </p>
          </template>
        </UCollapsible>
      </div>
    </template>
  </UDashboardPanel>
</template>

<script setup lang="ts">
definePageMeta({ auth: 'admin' });
const t = useTranslate();
useHead({ title: () => `${t('nav.system')} · Oizo` });

const { devices, error } = useDevices();
const { state: jobs } = useJobs();

const hasAgent = computed(() => devices.value?.some(device => device.kind === 'agent'));
const helpOpen = ref(false);
const topic = `${DEVICE_TOPIC}/<id>`;

const failing = computed(() => jobs.value?.jobs.filter(job => !job.needs && job.last?.error).length ?? 0);
// ISO dates sort as text.
const lastRun = computed(() =>
  jobs.value?.jobs
    .flatMap(job => job.last?.at ?? [])
    .sort()
    .at(-1),
);
</script>
