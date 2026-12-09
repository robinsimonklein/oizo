/** Application settings (administrators), and their partial saving. */
export const useAppSettings = () => {
  const t = useTranslate();
  const toast = useToast();
  const { data: settings, refresh, error } = useFetch<PublicSettings>('/api/settings', { key: 'settings' });

  const save = async (update: Partial<SettingsUpdate>, message = t('settings.saved')) => {
    try {
      settings.value = await $fetch<PublicSettings>('/api/settings', { method: 'PUT', body: update });
      toast.add({ title: message, color: 'success' });
      return true;
    } catch (failure) {
      const data = (failure as { data?: { message?: string } }).data;
      toast.add({ title: t('settings.rejected'), description: data?.message, color: 'error' });
      return false;
    }
  };

  return { settings, refresh, error, save };
};
