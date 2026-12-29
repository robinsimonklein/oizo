<template>
  <video
    ref="video"
    class="size-full object-cover"
    playsinline
    :aria-label="label"
    @loadeddata="shown"
    @playing="shown"
  />
</template>

<script setup lang="ts">
// Live view over MSE: go2rtc sends the camera's H.264 stream cut into fMP4, appended as it arrives to a
// MediaSource (ManagedMediaSource on iPhone, iOS 17.1 or later), with the camera's sound when it has some.
//
// Browsers, Safari on iPhone first, only play a video with sound once it has been played during a tap. The stream
// arrives well after the tap that asks for it, so the element stays in the page between two live views, and the tap
// calls `unlock()`, which plays it right away (still empty): WebKit then lets it play with sound for good. If the
// browser still refuses, the live view starts muted and `soundBlocked` says so, for `unmute()` on the next tap.
//
// A stream that fails, never shows an image or freezes is asked for once more, then given up with `error`.
const props = defineProps<{ cameraId: number; label: string; active: boolean }>();
const emit = defineEmits<{
  error: [];
  /** Whether the stream shows an image: false while it is awaited. */
  ready: [ready: boolean];
  nativeFullscreen: [active: boolean];
  audio: [available: boolean];
  soundBlocked: [blocked: boolean];
}>();

const CODECS = ['avc1.640029', 'avc1.64002A', 'avc1.640033', 'avc1.4D4029', 'avc1.42E01E', 'hvc1.1.6.L153.B0'];
const AUDIO_CODECS = ['mp4a.40.2', 'mp4a.40.5', 'opus', 'flac'];
/** Seconds kept behind the playback position. */
const KEEP = 10;
/** Beyond this lag behind the live edge, playback jumps forward. */
const MAX_DELAY = 1.5;
/** Seconds to wait for the first image: go2rtc starts at a key frame, which can be several seconds apart. */
const FIRST_IMAGE_WAIT = 10;
/** Seconds without anything new after which the stream counts as frozen. */
const FROZEN_AFTER = 6;
/** Seconds of good playback after which a new failure is worth another try. */
const STEADY_AFTER = 30;
/** Pause before the second try, in ms. */
const RETRY_DELAY = 1000;

type MediaSourceClass = typeof MediaSource;
const mediaSourceClass = () =>
  (window as unknown as { ManagedMediaSource?: MediaSourceClass }).ManagedMediaSource ?? window.MediaSource;

const video = useTemplateRef('video');
const { forget } = useNowPlaying(video, () => ({ title: props.label }));
let socket: WebSocket | undefined;
let objectUrl: string | undefined;

let ready = false;
let retried = false;
// Counted in ticks of one second rather than by the clock: a page iOS had put to sleep finds nothing late on waking.
let idle = 0;
let steady = 0;
let received = false;
let position = 0;

const shown = () => {
  if (ready || !objectUrl) return;
  ready = true;
  idle = 0;
  emit('ready', true);
};

const stop = () => {
  pauseWatch();
  cancelRetry();
  ready = false;
  emit('ready', false);
  emit('audio', false);
  emit('soundBlocked', false);
  socket?.close();
  socket = undefined;
  if (objectUrl) URL.revokeObjectURL(objectUrl);
  objectUrl = undefined;
  forget();
  // The element stays in the page: empty it, so that nothing keeps playing or loading.
  const element = video.value;
  if (element?.getAttribute('src')) {
    element.removeAttribute('src');
    element.load();
  }
};

const { start: retry, stop: cancelRetry } = useTimeoutFn(() => open(), RETRY_DELAY, { immediate: false });

/** The stream failed or froze: a second try, then the live view is given up. */
const fail = () => {
  stop();
  if (retried) return emit('error');
  retried = true;
  retry();
};

const { pause: pauseWatch, resume: resumeWatch } = useIntervalFn(
  () => {
    const element = video.value;
    if (!element) return;
    // Paused from the native player, the video stands still but its stream goes on.
    const alive = ready && received && (element.paused || element.currentTime !== position);
    received = false;
    position = element.currentTime;
    idle = alive ? 0 : idle + 1;
    if (alive && ++steady >= STEADY_AFTER) retried = false;
    if (idle >= (ready ? FROZEN_AFTER : FIRST_IMAGE_WAIT)) fail();
  },
  1000,
  { immediate: false },
);

/** Plays, with sound if the browser allows it, muted otherwise. */
const play = (element: HTMLVideoElement) =>
  element.play().catch((error: unknown) => {
    if (!(error instanceof DOMException) || error.name !== 'NotAllowedError' || element.muted) return;
    element.muted = true;
    emit('soundBlocked', true);
    element.play().catch(() => {});
  });

/** To call from the tap that starts the live view, before the stream is there. */
const unlock = () => {
  const element = video.value;
  if (!element) return;
  element.muted = false;
  element.play().catch(() => {});
};

/** To call from a tap, when the browser refused the sound. */
const unmute = () => {
  const element = video.value;
  if (!element) return;
  element.muted = false;
  emit('soundBlocked', false);
  play(element);
};

const open = () => {
  const element = video.value;
  const Source = mediaSourceClass();
  if (!element || !Source) return emit('error');

  const source = new Source();
  // ManagedMediaSource requires that playback does not go to AirPlay.
  element.disableRemotePlayback = true;
  const url = URL.createObjectURL(source);
  objectUrl = url;
  element.src = url;
  idle = 0;
  steady = 0;
  received = false;
  resumeWatch();

  source.addEventListener(
    'sourceopen',
    () => {
      // Stopped in the meantime.
      if (objectUrl !== url) return;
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
          // With an infinite duration, what can be sought is only what is declared here: the buffered window.
          source.setLiveSeekableRange?.(ranges.start(0), end);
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
        const supported = [
          ...CODECS.filter(codec => Source.isTypeSupported(`video/mp4; codecs="${codec}"`)),
          ...AUDIO_CODECS.filter(codec => Source.isTypeSupported(`audio/mp4; codecs="${codec}"`)),
        ];
        ws.send(JSON.stringify({ type: 'mse', value: supported.join(',') }));
      };
      ws.onmessage = event => {
        if (socket !== ws) return;
        if (typeof event.data === 'string') {
          const message = JSON.parse(event.data) as { type: string; value: string };
          // go2rtc cannot reach the camera, or has no codec in common with the browser.
          if (message.type === 'error') return fail();
          if (message.type !== 'mse') return;
          buffer = source.addSourceBuffer(message.value);
          // The codecs go2rtc chose, for example `video/mp4; codecs="avc1.4D4029,mp4a.40.2"`.
          emit(
            'audio',
            AUDIO_CODECS.some(codec => message.value.includes(codec)),
          );
          // A live stream has no end: without this, the duration follows the buffer and the native player (iPhone
          // fullscreen) shows a progress bar that fills up every second, instead of its "Live" indicator.
          source.duration = Infinity;
          buffer.mode = 'segments';
          buffer.addEventListener('updateend', flush);
          return;
        }
        received = true;
        queue.push(event.data as ArrayBuffer);
        flush();
        if (element.paused) play(element);
      };
      ws.onerror = () => socket === ws && fail();
      ws.onclose = event => event.code !== 1000 && socket === ws && fail();
    },
    { once: true },
  );
};

const start = () => {
  stop();
  retried = false;
  if (props.active) return open();
  // The native player would stay open on a black screen, hiding what the page says.
  exitNativeFullscreen();
};

/**
 * Fullscreen with the native player, where the page cannot go fullscreen itself (iPhone). Returns false if the
 * browser does not allow it.
 */
const {
  active: native,
  enter: enterNativeFullscreen,
  exit: exitNativeFullscreen,
} = useNativeFullscreen(video, () => {
  // When leaving the native player, iOS pauses the video: live view resumes.
  if (video.value && props.active) play(video.value);
});
watch(native, value => emit('nativeFullscreen', value));
defineExpose({ enterNativeFullscreen, unlock, unmute });

onMounted(start);
watch(() => [props.cameraId, props.active], start);
onUnmounted(stop);
</script>
