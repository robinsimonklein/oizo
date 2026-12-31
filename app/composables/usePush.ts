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

/** Where this browser remembers that the offer to enable them was put off. */
const LATER_KEY = 'oizo:push-later';

/** This device's Web Push subscription. On iPhone, the application must be installed on the home screen. */
export const usePush = () => {
  const t = useTranslate();
  const toast = useToast();
  /** True once the browser has been looked at: what follows means nothing before. */
  const ready = ref(false);
  const supported = ref(false);
  /** An iPhone or iPad outside the installed application: Web Push does not exist there, we say so. */
  const needsInstall = ref(false);
  /** Opened over plain http: the browser has neither service worker nor Web Push. */
  const insecure = ref(false);
  const permission = ref<NotificationPermission>('default');
  const subscribed = ref(false);
  const busy = ref(false);
  const postponed = ref(true);
  /** The installed application on a device never asked: the moment to offer them, once (`PhoneSetupBanner`). */
  const due = computed(() => supported.value && permission.value === 'default' && !postponed.value);

  // The worker is registered by the PWA module (`pwa` in `nuxt.config.ts`); without one after a while, we give up.
  const registration = () =>
    Promise.race([
      navigator.serviceWorker.ready,
      new Promise<never>((_resolve, reject) => setTimeout(() => reject(new Error('No service worker')), 10_000)),
    ]);

  // Before the first drawing: what depends on it does not push the page once there.
  onBeforeMount(async () => {
    supported.value = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
    insecure.value = !window.isSecureContext;
    needsInstall.value =
      !supported.value &&
      !insecure.value &&
      isIosDevice(navigator.userAgent, navigator.maxTouchPoints) &&
      !isStandalone();
    postponed.value = !isStandalone() || !!localStorage.getItem(LATER_KEY);
    ready.value = true;
    if (!supported.value) return;
    permission.value = Notification.permission;
    // No subscription without the permission: the browser is only asked for it then.
    if (permission.value !== 'granted') return;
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

  /** Subscribes this device and says how it went. To call right on a tap: iOS refuses the question otherwise. */
  const enable = async () => {
    try {
      if (!(await subscribe())) return false;
      toast.add({ title: t('settings.notifications.activated'), color: 'success' });
      return true;
    } catch {
      toast.add({ title: t('settings.notifications.activationFailed'), color: 'error' });
      return false;
    }
  };

  /** Not now: this browser does not offer them again. The settings still do. */
  const later = () => {
    localStorage.setItem(LATER_KEY, '1');
    postponed.value = true;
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

  return {
    ready,
    supported,
    needsInstall,
    insecure,
    permission,
    subscribed,
    busy,
    due,
    enable,
    later,
    unsubscribe,
  };
};
