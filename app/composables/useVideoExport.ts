const pad = (value: number) => String(value).padStart(2, '0');

/** `oizo-2026-12-15-1432.mp4`: the file sorts by the moment of its visit. */
export const videoFileName = (startedAt: string) => {
  const at = new Date(startedAt);
  const day = `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`;
  return `oizo-${day}-${pad(at.getHours())}${pad(at.getMinutes())}.mp4`;
};

/**
 * Keeps a visit's video: on a phone or a tablet through the system's share sheet, the only way a web page has to put
 * a video in the gallery ("Save Video" on iOS); elsewhere as a downloaded file.
 */
export const useVideoExport = () => {
  const t = useTranslate();
  const toast = useToast();
  const saving = ref(false);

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
        toast.add({
          title: t('visit.videoReady'),
          icon: 'i-ph-film-strip',
          duration: 0,
          actions: [{ label: t('visit.saveVideoConfirm'), onClick: () => void share(file) }],
        });
        return;
      }
      download(file);
    }
  };

  const save = async (visit: { id: number; startedAt: string }) => {
    if (saving.value) return;
    saving.value = true;
    const progress = toast.add({ title: t('visit.savingVideo'), icon: 'i-ph-circle-notch', duration: 0, close: false });
    try {
      // The server burns who is on screen and the time into the video: the clock is in this browser's time zone.
      const blob = await $fetch<Blob>(`/api/visits/${visit.id}/video/export.mp4`, {
        query: { tz: Intl.DateTimeFormat().resolvedOptions().timeZone },
        responseType: 'blob',
      });
      const file = new File([blob], videoFileName(visit.startedAt), { type: 'video/mp4' });
      toast.remove(progress.id);
      // With a mouse, a file in the downloads folder is what is expected, even where files can be shared.
      const touch = window.matchMedia('(pointer: coarse)').matches;
      if (touch && navigator.canShare?.({ files: [file] })) await share(file);
      else download(file);
    } catch {
      toast.remove(progress.id);
      toast.add({ title: t('visit.saveVideoFailed'), color: 'error' });
    } finally {
      saving.value = false;
    }
  };

  return { save, saving };
};
