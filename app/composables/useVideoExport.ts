const pad = (value: number) => String(value).padStart(2, '0');

/** `oizo-2026-12-15-1432.mp4`: the file sorts by the moment of its visit. */
export const videoFileName = (startedAt: string) => {
  const at = new Date(startedAt);
  const day = `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`;
  return `oizo-${day}-${pad(at.getHours())}${pad(at.getMinutes())}.mp4`;
};

/**
 * Keeps a visit's video: on a phone or a tablet through the system's share sheet, the only way a web page has to put
 * a video in the gallery ("Save Video" on iOS); elsewhere as a downloaded file. A modal (`VideoExportModal`) shows the
 * wait, and offers one more press when the browser no longer lets the page open the share sheet by itself.
 */
export const useVideoExport = () => {
  const t = useTranslate();
  const toast = useToast();
  /** `preparing` while the server makes the file, `ready` when a press is needed to share it. */
  const phase = ref<'idle' | 'preparing' | 'ready'>('idle');
  const saving = computed(() => phase.value === 'preparing');
  let ready: File | undefined;
  let aborter: AbortController | undefined;

  const download = (file: File) => {
    const url = URL.createObjectURL(file);
    const link = document.createElement('a');
    link.href = url;
    link.download = file.name;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  };

  const share = async (file: File) => {
    try {
      await navigator.share({ files: [file] });
    } catch (failure) {
      const name = (failure as { name?: string }).name;
      // Closed without choosing: nothing to say.
      if (name === 'AbortError') return;
      // Fetching the video took longer than the browser remembers the press that asked for it: one more is needed.
      if (name === 'NotAllowedError') {
        ready = file;
        phase.value = 'ready';
        return;
      }
      download(file);
    }
  };

  /** The press on the modal's button, which the browser accepts to open the share sheet. */
  const shareReady = () => {
    const file = ready;
    close();
    if (file) void share(file);
  };

  const close = () => {
    aborter?.abort();
    aborter = undefined;
    ready = undefined;
    phase.value = 'idle';
  };

  const open = computed({
    get: () => phase.value !== 'idle',
    set: value => !value && close(),
  });

  const save = async (visit: { id: number; startedAt: string }) => {
    if (phase.value === 'preparing') return;
    ready = undefined;
    phase.value = 'preparing';
    const current = (aborter = new AbortController());
    try {
      // The server burns who is on screen and the time into the video: the clock is in this browser's time zone.
      const blob = await $fetch<Blob>(`/api/visits/${visit.id}/video/export.mp4`, {
        query: { tz: Intl.DateTimeFormat().resolvedOptions().timeZone },
        responseType: 'blob',
        signal: current.signal,
      });
      if (current.signal.aborted) return;
      const file = new File([blob], videoFileName(visit.startedAt), { type: 'video/mp4' });
      aborter = undefined;
      phase.value = 'idle';
      // With a mouse, a file in the downloads folder is what is expected, even where files can be shared.
      const touch = window.matchMedia('(pointer: coarse)').matches;
      if (touch && navigator.canShare?.({ files: [file] })) await share(file);
      else download(file);
    } catch {
      // Cancelled from the modal: nothing to say.
      if (current.signal.aborted) return;
      aborter = undefined;
      phase.value = 'idle';
      toast.add({ title: t('visit.saveVideoFailed'), color: 'error' });
    }
  };

  return { save, saving, phase, open, shareReady };
};
