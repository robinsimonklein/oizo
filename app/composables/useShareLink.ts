type Link = Pick<Share, 'token'>;

/** Copies the way browsers did before the clipboard's API, the only one over plain http; `false` when refused. */
const copySelection = (text: string) => {
  const field = document.createElement('textarea');
  field.value = text;
  field.readOnly = true;
  field.style.cssText = 'position:fixed;opacity:0';
  document.body.append(field);
  field.select();
  try {
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    field.remove();
  }
};

/** The full address of a shared link, copying it, and sharing a visit in one press. */
export const useShareLink = () => {
  const origin = useRequestURL({ xForwardedHost: true, xForwardedProto: true }).origin;
  const t = useTranslate();
  const toast = useToast();

  const shareUrl = (share: Link) => `${origin}${sharePath(share.token)}`;

  /**
   * Copies the address; `false` when the browser refuses. A link still being made is handed over as a promise: Safari
   * only lets a page copy during the press, not once the server has answered.
   */
  const copyShare = async (share: Link | Promise<Link>) => {
    try {
      const address = Promise.resolve(share).then(link => new Blob([shareUrl(link)], { type: 'text/plain' }));
      await navigator.clipboard.write([new ClipboardItem({ 'text/plain': address })]);
      return true;
    } catch {
      // Refused, or missing: browsers keep it for https.
      return Promise.resolve(share).then(
        link => copySelection(shareUrl(link)),
        () => false,
      );
    }
  };

  /** Whether the device is pressed with a finger: it shares through the system, a mouse copies. */
  const touch = useMediaQuery('(pointer: coarse)');
  /** For a moment after a copy: the button says so itself where it offered to copy, a message elsewhere. */
  const copied = refAutoReset(false, 2_500);
  const sayCopied = () => {
    if (touch.value) toast.add({ title: t('share.copied'), color: 'success' });
    else copied.value = true;
  };

  /** Opens the system's share sheet; `false` when the browser has none or refuses. */
  const sendShare = async (share: Link) => {
    if (typeof navigator.share !== 'function') return false;
    try {
      await navigator.share({ url: shareUrl(share) });
      return true;
    } catch (failure) {
      // Closed without choosing, or already open: nothing to say.
      return ['AbortError', 'InvalidStateError'].includes((failure as { name?: string }).name ?? '');
    }
  };

  const sharing = ref(false);
  /**
   * Shares a visit in one press: the system's share sheet on a phone or a tablet, the link copied with a mouse, even
   * where a sheet exists.
   */
  const shareVisit = async (visitId: number) => {
    if (sharing.value) return;
    sharing.value = true;
    try {
      const made = $fetch<Link>(`/api/visits/${visitId}/share`, { method: 'POST' });
      const copying = touch.value ? undefined : copyShare(made);
      const share = await made;
      // The sheet stays open as long as wanted: the button does not wait for it.
      sharing.value = false;
      if (touch.value && (await sendShare(share))) return;
      if (await (copying ?? copyShare(share))) sayCopied();
      // The browser no longer takes it as an answer to the press: one more is needed.
      else
        toast.add({
          title: t('share.createdNotCopied'),
          color: 'success',
          actions: [
            {
              label: t('share.copy'),
              color: 'neutral',
              variant: 'outline',
              onClick: () => void copyShare(share).then(done => done && sayCopied()),
            },
          ],
        });
    } catch (failure) {
      const data = (failure as { data?: { message?: string } }).data;
      toast.add({ title: data?.message ?? t('common.error'), color: 'error' });
    } finally {
      sharing.value = false;
    }
  };

  return { shareUrl, copyShare, sendShare, shareVisit, sharing, touch, copied };
};
