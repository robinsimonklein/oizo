<template>
  <UDashboardPanel id="settings-about">
    <template #header>
      <AppNavbar :title="t('settings.about.title')" back="/settings">
        <UButton
          icon="i-ph-arrows-clockwise"
          color="neutral"
          variant="ghost"
          :aria-label="t('common.refresh')"
          @click="refresh()"
        />
      </AppNavbar>
    </template>

    <template #body>
      <div class="w-full max-w-2xl space-y-6">
        <UAlert v-if="error" color="error" variant="subtle" :title="t('settings.about.loadFailed')" />

        <ul v-else-if="status" class="divide-default border-default divide-y rounded-lg border">
          <li v-for="check in checks" :key="check.label" class="flex items-start gap-3 px-4 py-3">
            <UIcon
              :name="check.ok ? 'i-ph-check-circle' : 'i-ph-warning-circle'"
              :class="check.ok ? 'text-success' : 'text-warning'"
              class="mt-0.5 size-5 shrink-0"
            />
            <div class="min-w-0">
              <p class="text-highlighted text-sm font-medium">{{ check.label }}</p>
              <i18n-t
                v-if="check.since"
                keypath="settings.about.databaseSince"
                scope="global"
                tag="p"
                class="text-muted text-sm break-words"
              >
                <template #size>{{ check.since.size }}</template>
                <template #visits>{{ check.since.visits }}</template>
                <template #date><ShortDay :at="check.since.date" /></template>
              </i18n-t>
              <p v-else class="text-muted text-sm break-words">{{ check.detail }}</p>
            </div>
          </li>
        </ul>

        <div class="space-y-1 text-sm">
          <p class="text-highlighted font-medium select-none" @click="versionClick">Oizo {{ version }}</p>
          <p v-if="newer" class="text-muted">
            {{ t('settings.about.newVersion', { version: newer.version }) }}
            <ULink :to="newer.url" target="_blank" class="text-primary underline">{{
              t('settings.about.releaseNotes')
            }}</ULink>
          </p>
        </div>

        <i18n-t keypath="settings.about.credits" tag="p" class="text-muted text-sm">
          <template #ioc>
            <ULink to="https://worldbirdnames.org" target="_blank" class="underline">IOC World Bird List</ULink>
          </template>
          <template #openMeteo>
            <ULink to="https://open-meteo.com" target="_blank" class="underline">Open-Meteo</ULink>
          </template>
        </i18n-t>
      </div>
    </template>
  </UDashboardPanel>
</template>

<script setup lang="ts">
definePageMeta({ auth: 'admin' });
const t = useTranslate();
const { formatBytes } = useFormat();
const { version } = useRuntimeConfig().public;
const newer = useNewerRelease();
useHead({ title: () => `${t('settings.about.pageTitle')} · Oizo` });

// Easter egg: five quick clicks on the version.
let clicks = 0;
let resetTimer: ReturnType<typeof setTimeout> | undefined;
function versionClick() {
  clearTimeout(resetTimer);
  resetTimer = setTimeout(() => (clicks = 0), 1500);
  if (++clicks < 5) return;
  clicks = 0;
  useToast().add({ title: t('settings.about.positive'), icon: 'i-ph-smiley' });
  window.open('https://www.youtube.com/watch?v=p2OFUmv1X94', '_blank', 'noopener');
}
onBeforeUnmount(() => clearTimeout(resetTimer));

const { data: status, error, refresh } = useFetch<AppStatus>('/api/status', { key: 'status', server: false });
useEvents(['status'], () => refresh());

const checks = computed(() => {
  const { frigate, broker, model, identification, database, storage } = status.value!;
  return [
    {
      label: 'Frigate',
      ok: !!frigate?.ok,
      detail: !frigate
        ? t('settings.about.notConfigured')
        : frigate.ok
          ? t('settings.about.frigateOk', {
              version: frigate.version ?? t('settings.about.unknownVersion'),
              cameras: frigate.cameras.join(', ') || t('common.none').toLowerCase(),
            })
          : frigate.error,
    },
    {
      label: t('frigate.broker'),
      ok: broker.state === 'connected',
      detail: broker.state === 'error' ? (broker.error ?? '') : t(`settings.about.broker.${broker.state}`),
    },
    {
      label: t('settings.identification.model'),
      ok: model.present,
      detail: model.present
        ? t('settings.about.pending', { count: identification.pending })
        : t('settings.about.modelMissing'),
    },
    {
      label: t('settings.about.storage'),
      ok: !storage.problems.length,
      detail: [
        t('settings.about.paths', { database: storage.database, media: storage.media, cache: storage.cache }),
        ...storage.problems,
      ].join(' '),
    },
    {
      label: t('settings.about.database'),
      ok: true,
      detail: t('settings.about.databaseSize', {
        size: formatBytes(database.size),
        visits: t('summary.visits', { count: database.visits }),
      }),
      since: database.oldestVisit
        ? {
            size: formatBytes(database.size),
            visits: t('summary.visits', { count: database.visits }),
            date: database.oldestVisit,
          }
        : undefined,
    },
  ];
});
</script>
