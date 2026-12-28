/**
 * Connecting a service: saves the application's credentials if they changed, then leaves for the service's own page,
 * which sends back to ours (`callback.get.ts`).
 */
export const useIntegrationConnect = (
  provider: () => IntegrationProvider,
  status: () => NetatmoStatus | InaturalistStatus,
) => {
  const t = useTranslate();
  const toast = useToast();

  const clientId = ref(status().clientId);
  const clientSecret = ref('');
  const ready = computed(() => !!clientId.value.trim() && (status().clientSecretSet || !!clientSecret.value.trim()));

  const connecting = ref(false);
  const connect = async () => {
    if (!ready.value || connecting.value) return;
    connecting.value = true;
    try {
      const id = clientId.value.trim();
      const secret = clientSecret.value.trim();
      if (secret || id !== status().clientId)
        await $fetch(`/api/integrations/${provider()}`, {
          method: 'PUT',
          body: { clientId: id, ...(secret && { clientSecret: secret }) },
        });
      await navigateTo(`/api/integrations/${provider()}/authorize`, { external: true });
    } catch (failure) {
      connecting.value = false;
      toast.add({ title: errorText(failure) ?? t('common.error'), color: 'error' });
    }
  };
  return { clientId, clientSecret, ready, connecting, connect };
};
