const toBytes = (base64: string) => {
  const padded = base64
    .padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=')
    .replace(/-/g, '+')
    .replace(/_/g, '/');
  return Uint8Array.from(atob(padded), char => char.charCodeAt(0));
};

const sameKey = (key: ArrayBuffer | null | undefined, publicKey: string) => {
  if (!key) return false;
  const expected = toBytes(publicKey);
  const actual = new Uint8Array(key);
  return actual.length === expected.length && actual.every((byte, index) => byte === expected[index]);
};

/**
 * Registers this device's existing subscription again with the current session: the server forgets a device when the
 * session that registered it ends (sign-out, password change). A subscription made with an older instance key is
 * replaced. Does nothing when notifications were never enabled on this device.
 */
export const syncPushSubscription = async () => {
  try {
    if (!('serviceWorker' in navigator) || !('PushManager' in window) || Notification.permission !== 'granted') return;
    const worker = await navigator.serviceWorker.getRegistration();
    let subscription = await worker?.pushManager.getSubscription();
    if (!worker || !subscription) return;
    const { publicKey } = await $fetch<{ publicKey: string }>('/api/notifications/vapid');
    if (!sameKey(subscription.options.applicationServerKey, publicKey)) {
      await subscription.unsubscribe();
      subscription = await worker.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: toBytes(publicKey),
      });
    }
    await $fetch('/api/notifications/subscription', { method: 'POST', body: subscription.toJSON() });
  } catch {
    // Best effort: the notification settings page lets the account subscribe again.
  }
};

/** This device's Web Push subscription. On iPhone, the application must be installed on the home screen. */
export const usePush = () => {
  const supported = ref(false);
  const permission = ref<NotificationPermission>('default');
  const subscribed = ref(false);
  const busy = ref(false);

  // The worker is registered by the PWA module (`pwa` in `nuxt.config.ts`); without one after a while, we give up.
  const registration = () =>
    Promise.race([
      navigator.serviceWorker.ready,
      new Promise<never>((_resolve, reject) => setTimeout(() => reject(new Error('No service worker')), 10_000)),
    ]);

  onMounted(async () => {
    supported.value = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
    if (!supported.value) return;
    permission.value = Notification.permission;
    subscribed.value = await registration()
      .then(async worker => !!(await worker.pushManager.getSubscription()))
      .catch(() => false);
  });

  const subscribe = async () => {
    busy.value = true;
    try {
      permission.value = await Notification.requestPermission();
      if (permission.value !== 'granted') return false;
      const { publicKey } = await $fetch<{ publicKey: string }>('/api/notifications/vapid');
      const worker = await registration();
      let subscription = await worker.pushManager.getSubscription();
      // Subscribed with a key the instance no longer has: subscribe again.
      if (subscription && !sameKey(subscription.options.applicationServerKey, publicKey)) {
        await subscription.unsubscribe();
        subscription = null;
      }
      subscription ??= await worker.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: toBytes(publicKey),
      });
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
