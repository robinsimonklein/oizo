<template>
  <UAlert v-if="alert" v-bind="alert.props" variant="subtle">
    <template v-if="alert.lastMessageAt" #title>
      {{ alert.props.title }}
      <i18n-t keypath="broker.lastDetection" scope="global" tag="span">
        <template #time><TimeOfDay :at="alert.lastMessageAt" /></template>
      </i18n-t>
    </template>
  </UAlert>
</template>

<script setup lang="ts">
const t = useTranslate();
const { data: status, refresh } = useFetch<AppStatus>('/api/status', { key: 'status', server: false });
// The listener's state, and the last detection it received.
useEvents(['status', 'visits'], () => refresh());

// State of the detection listener, as the server sees it.
const alert = computed(() => {
  const broker = status.value?.broker;
  if (!broker) return undefined;

  switch (broker.state) {
    case 'connected':
      return {
        props: { color: 'success' as const, icon: 'i-ph-broadcast', title: t('broker.live') },
        lastMessageAt: broker.lastMessageAt,
      };
    case 'connecting':
      return { props: { color: 'neutral' as const, icon: 'i-ph-spinner', title: t('broker.connecting') } };
    case 'error':
      return {
        props: {
          color: 'error' as const,
          icon: 'i-ph-warning-circle',
          title: t('broker.unreachable'),
          description: broker.error ?? undefined,
        },
      };
    default:
      return { props: { color: 'warning' as const, icon: 'i-ph-broadcast', title: t('broker.none') } };
  }
});
</script>
