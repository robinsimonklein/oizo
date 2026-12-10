<template>
  <video ref="video" class="size-full object-cover" autoplay muted playsinline :aria-label="label" />
</template>

<script setup lang="ts">
// Live view over MSE: go2rtc sends the camera's H.264 stream cut into fMP4, appended as it arrives to a
// MediaSource (ManagedMediaSource on iPhone, iOS 17.1 or later).
const props = defineProps<{ cameraId: number; label: string }>();
const emit = defineEmits<{ error: []; nativeFullscreen: [active: boolean] }>();

const CODECS = ['avc1.640029', 'avc1.64002A', 'avc1.640033', 'avc1.4D4029', 'avc1.42E01E', 'hvc1.1.6.L153.B0'];
/** Seconds kept behind the playback position. */
const KEEP = 10;
/** Beyond this lag behind the live edge, playback jumps forward. */
const MAX_DELAY = 1.5;

type MediaSourceClass = typeof MediaSource;
const mediaSourceClass = () =>
  (window as unknown as { ManagedMediaSource?: MediaSourceClass }).ManagedMediaSource ?? window.MediaSource;

const video = useTemplateRef('video');
let socket: WebSocket | undefined;
let objectUrl: string | undefined;

const stop = () => {
  socket?.close();
  socket = undefined;
  if (objectUrl) URL.revokeObjectURL(objectUrl);
  objectUrl = undefined;
};

const start = () => {
  stop();
  const element = video.value;
  const Source = mediaSourceClass();
  if (!element || !Source) return emit('error');

  const source = new Source();
  // ManagedMediaSource requires that playback does not go to AirPlay.
  element.disableRemotePlayback = true;
  objectUrl = URL.createObjectURL(source);
  element.src = objectUrl;

  source.addEventListener(
    'sourceopen',
    () => {
      const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${protocol}//${location.host}/api/cameras/${props.cameraId}/live`);
      ws.binaryType = 'arraybuffer';
      socket = ws;

      let buffer: SourceBuffer | undefined;
      const queue: ArrayBuffer[] = [];

      const flush = () => {
        if (!buffer || buffer.updating) return;
        const ranges = buffer.buffered;
        if (ranges.length) {
          const end = ranges.end(ranges.length - 1);
          // Stay as close as possible to the live edge, and keep memory from growing.
          if (end - element.currentTime > MAX_DELAY) element.currentTime = end - 0.3;
          if (element.currentTime - ranges.start(0) > KEEP * 2) {
            return buffer.remove(ranges.start(0), element.currentTime - KEEP);
          }
        }
        const next = queue.shift();
        if (next) buffer.appendBuffer(next);
      };

      ws.onopen = () => {
        const supported = CODECS.filter(codec => Source.isTypeSupported(`video/mp4; codecs="${codec}"`));
        ws.send(JSON.stringify({ type: 'mse', value: supported.join(',') }));
      };
      ws.onmessage = event => {
        if (typeof event.data === 'string') {
          const message = JSON.parse(event.data) as { type: string; value: string };
          if (message.type !== 'mse') return;
          buffer = source.addSourceBuffer(message.value);
          buffer.mode = 'segments';
          buffer.addEventListener('updateend', flush);
          return;
        }
        queue.push(event.data as ArrayBuffer);
        flush();
        element.play().catch(() => {});
      };
      ws.onerror = () => emit('error');
      ws.onclose = event => event.code !== 1000 && socket === ws && emit('error');
    },
    { once: true },
  );
};

/**
 * Fullscreen with the native player, where the page cannot go fullscreen itself (iPhone). Returns false if the
 * browser does not allow it.
 */
type IosVideo = HTMLVideoElement & {
  webkitEnterFullscreen?: () => void;
  webkitExitFullscreen?: () => void;
  webkitSupportsFullscreen?: boolean;
  webkitDisplayingFullscreen?: boolean;
};
const enterNativeFullscreen = () => {
  const element = video.value as IosVideo | null;
  if (!element?.webkitEnterFullscreen || element.webkitSupportsFullscreen === false) return false;
  element.webkitEnterFullscreen();
  return true;
};
defineExpose({ enterNativeFullscreen });

const began = () => emit('nativeFullscreen', true);
// When leaving the native player, iOS pauses the video: live view resumes.
const ended = () => {
  emit('nativeFullscreen', false);
  video.value?.play().catch(() => {});
};

onMounted(() => {
  start();
  video.value?.addEventListener('webkitbeginfullscreen', began);
  video.value?.addEventListener('webkitendfullscreen', ended);
});
watch(() => props.cameraId, start);
// A video removed from the page while the native player shows it can leave an iPhone home screen app unable to take any
// tap once the player is closed: the player is closed first.
onBeforeUnmount(() => {
  const element = video.value as IosVideo | null;
  if (element?.webkitDisplayingFullscreen) element.webkitExitFullscreen?.();
});
onUnmounted(() => {
  video.value?.removeEventListener('webkitbeginfullscreen', began);
  video.value?.removeEventListener('webkitendfullscreen', ended);
  stop();
});
</script>
