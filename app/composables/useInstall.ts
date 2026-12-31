/** What this browser remembers: the offer put off (`later`), or Oizo `installed` from it. */
const STORAGE_KEY = 'oizo:install';

/** Chrome's and Samsung Internet's installation prompt, kept until it is asked for. Neither Safari nor Firefox has it. */
type InstallPromptEvent = Event & { prompt: () => Promise<{ outcome: 'accepted' | 'dismissed' }> };

// Out of `useState`, which would wrap the event: its `prompt()` only works on the event itself. Browser only.
const nativePrompt = shallowRef<InstallPromptEvent>();
const answer = ref<string | null>(null);

const remember = (value: 'later' | 'installed') => {
  localStorage.setItem(STORAGE_KEY, value);
  answer.value = value;
};

/** Listens to the browser from the start: it proposes the installation once, before any screen is there to take it. */
export const listenToInstall = () => {
  answer.value = localStorage.getItem(STORAGE_KEY);
  window.addEventListener('beforeinstallprompt', event => {
    // A computer's browser keeps its own way of proposing it.
    if (!installGuide(navigator.userAgent, navigator.maxTouchPoints)) return;
    event.preventDefault();
    nativePrompt.value = event as InstallPromptEvent;
    // Proposed again by the browser: it is no longer installed.
    if (answer.value === 'installed') {
      localStorage.removeItem(STORAGE_KEY);
      answer.value = null;
    }
  });
  window.addEventListener('appinstalled', () => {
    nativePrompt.value = undefined;
    remember('installed');
  });
};

/**
 * Installing Oizo on a phone or a tablet: full screen, from its own icon and, on iPhone and iPad, the only way to get
 * notifications. The browser's own prompt where there is one, otherwise a short help (`InstallHelpModal`).
 */
export const useInstall = () => {
  const helpOpen = useState('install-help', () => false);

  /** How it is done here; null where there is nothing to install (computer, installed application, plain http). */
  const guide = ref<InstallGuide | null>(null);
  // Before the first drawing: what depends on it does not push the page once there.
  onBeforeMount(() => {
    if (window.isSecureContext && !isStandalone()) {
      guide.value = installGuide(navigator.userAgent, navigator.maxTouchPoints);
    }
  });

  const available = computed(() => !!guide.value);
  const installed = computed(() => answer.value === 'installed');
  /** True until the offer is answered in this browser. The settings keep the way to install. */
  const due = computed(() => available.value && !answer.value);
  /** The browser installs it itself, without the help. */
  const native = computed(() => !!nativePrompt.value);

  const install = async () => {
    const event = nativePrompt.value;
    if (!event) {
      helpOpen.value = true;
      return;
    }
    // It only works once: the browser gives another one if it is refused.
    nativePrompt.value = undefined;
    const { outcome } = await event.prompt();
    if (outcome === 'accepted') remember('installed');
  };

  const later = () => remember('later');

  return { guide, available, installed, due, native, helpOpen, install, later };
};
