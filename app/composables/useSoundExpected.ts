/**
 * Whether a visit probably has a sound to show, for its room to be kept while the server is asked: as the last one
 * had, since it depends on the camera having a microphone.
 */
export const useSoundExpected = () => {
  const { loggedIn } = useUserSession();
  const last = useKeptAnswer<boolean>('visit-sound');
  return {
    expected: loggedIn.value && (last.read([]) ?? true),
    learn: (heard: boolean) => last.write([], heard),
  };
};
