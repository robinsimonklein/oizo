/** Where this browser remembers that the screen was put off, until the application is installed. */
const STORAGE_KEY = 'oizo:onboarding-later';

/** The first screen of each account (`/onboarding`), shown once: not the instance's wizard (`/welcome`). */
export const useOnboarding = () => {
  const { user, confirmed, patchUser } = useUserSession();
  const isDue = () => user.value?.onboardedAt === null && !localStorage.getItem(STORAGE_KEY);

  /** True when the account has not seen the screen yet. */
  const needed = async () => {
    if (user.value?.onboardedAt || localStorage.getItem(STORAGE_KEY)) return false;
    // The session kept on the device may be older than the answer: only the server's says that it was never seen.
    await confirmed();
    return isDue();
  };

  /** Done for the account, on every device. */
  const finish = async () => {
    await $fetch('/api/onboarding', { method: 'POST' });
    patchUser({ onboardedAt: new Date() });
  };

  /**
   * Done for this browser only. On iPhone, notifications are enabled from the installed application, which has a
   * storage of its own: the screen shows up there again.
   */
  const postpone = () => localStorage.setItem(STORAGE_KEY, '1');

  return { needed, finish, postpone };
};
