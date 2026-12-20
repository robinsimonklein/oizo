import type { NotificationPreference, NotificationType } from '~~/shared/utils/notification';

/** What the account wants to receive, as a draft to edit then save. */
export const useNotificationPreferences = () => {
  const { data, error } = useFetch<NotificationPreference>('/api/notifications/preferences', {
    key: 'notification-preferences',
  });
  const state = ref<NotificationPreference>();
  watch(data, value => value && (state.value = { ...value, types: [...value.types] }), { immediate: true });

  const toggle = (type: NotificationType, on: boolean | 'indeterminate') => {
    if (!state.value) return;
    const others = state.value.types.filter(item => item !== type);
    state.value.types = on === true ? [...others, type] : others;
  };

  const save = async () => {
    if (!state.value) return;
    // The browser's time zone is used to place the quiet hours, and to write the times.
    data.value = await $fetch<NotificationPreference>('/api/notifications/preferences', {
      method: 'PUT',
      body: { ...state.value, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone },
    });
  };

  return { state, error, toggle, save };
};
