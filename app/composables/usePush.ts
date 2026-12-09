const toBytes = (base64: string) => {
  const padded = base64
    .padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=')
    .replace(/-/g, '+')
    .replace(/_/g, '/');
  return Uint8Array.from(atob(padded), char => char.charCodeAt(0));
};

/** This device's Web Push subscription. On iPhone, the application must be installed on the home screen. */
export const usePush = () => {
  const supported = ref(false);
  const permission = ref<NotificationPermission>('default');
  const subscribed = ref(false);
  const busy = ref(false);

  const registration = () => navigator.serviceWorker.register('/sw.js').then(() => navigator.serviceWorker.ready);

  onMounted(async () => {
    supported.value = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
    if (!supported.value) return;
    permission.value = Notification.permission;
    subscribed.value = !!(await (await registration()).pushManager.getSubscription());
  });

  const subscribe = async () => {
    busy.value = true;
    try {
      permission.value = await Notification.requestPermission();
      if (permission.value !== 'granted') return false;
      const { publicKey } = await $fetch<{ publicKey: string }>('/api/notifications/vapid');
      const worker = await registration();
      const subscription =
        (await worker.pushManager.getSubscription()) ??
        (await worker.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toBytes(publicKey) }));
      await $fetch('/api/notifications/subscription', { method: 'POST', body: subscription.toJSON() });
      subscribed.value = true;
      return true;
    } finally {
      busy.value = false;
    }
  };

  const unsubscribe = async () => {
    busy.value = true;
    try {
      const subscription = await (await registration()).pushManager.getSubscription();
      if (subscription) {
        await $fetch('/api/notifications/subscription', {
          method: 'DELETE',
          body: { endpoint: subscription.endpoint },
        });
        await subscription.unsubscribe();
      }
      subscribed.value = false;
    } finally {
      busy.value = false;
    }
  };

  // On iPhone, outside the installed application, Web Push does not exist: we say so rather than hide the button.
  const standalone = () =>
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as { standalone?: boolean }).standalone === true;

  return { supported, permission, subscribed, busy, subscribe, unsubscribe, standalone };
};
