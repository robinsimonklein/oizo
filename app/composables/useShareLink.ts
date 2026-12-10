/** The full address of a shared link, and copying it. */
export const useShareLink = () => {
  const origin = useRequestURL({ xForwardedHost: true, xForwardedProto: true }).origin;
  const { copy, isSupported } = useClipboard({ legacy: true });

  const shareUrl = (share: Pick<Share, 'token'>) => `${origin}${sharePath(share.token)}`;

  /** Copies the address; `false` when the browser refuses. */
  const copyShare = async (share: Pick<Share, 'token'>) => {
    if (!isSupported.value) return false;
    try {
      await copy(shareUrl(share));
      return true;
    } catch {
      return false;
    }
  };

  return { shareUrl, copyShare };
};
