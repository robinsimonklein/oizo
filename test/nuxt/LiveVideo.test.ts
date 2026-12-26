import { mountSuspended } from '@nuxt/test-utils/runtime';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import LiveVideo from '~/components/LiveVideo.vue';

/** go2rtc's side of the live view: what the page opened, and what is sent to it. */
class FakeSocket {
  static all: FakeSocket[] = [];
  binaryType = '';
  onopen?: () => void;
  onmessage?: (_event: { data: unknown }) => void;
  onerror?: () => void;
  onclose?: (_event: { code: number }) => void;
  send = vi.fn();
  close = vi.fn();
  constructor() {
    FakeSocket.all.push(this);
  }
}

class FakeSource {
  static isTypeSupported = () => true;
  duration = 0;
  addEventListener(_: string, listener: () => void) {
    queueMicrotask(listener);
  }
  addSourceBuffer = () => ({
    updating: false,
    buffered: { length: 0 },
    mode: '',
    addEventListener: () => {},
    appendBuffer: () => {},
  });
}

let mounted: Awaited<ReturnType<typeof mountSuspended>> | undefined;
const mount = async () => {
  mounted = await mountSuspended(LiveVideo, { props: { cameraId: 1, label: 'Live', active: true } });
  await vi.advanceTimersByTimeAsync(0);
  return mounted;
};
const latest = () => FakeSocket.all.at(-1)!;
const play = (wrapper: NonNullable<typeof mounted>) => {
  latest().onmessage!({ data: JSON.stringify({ type: 'mse', value: 'video/mp4; codecs="avc1.4D4029"' }) });
  return wrapper.find('video').trigger('loadeddata');
};

describe('LiveVideo', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    FakeSocket.all = [];
    vi.stubGlobal('WebSocket', FakeSocket);
    vi.stubGlobal('MediaSource', FakeSource);
    vi.stubGlobal('ManagedMediaSource', undefined);
    vi.spyOn(URL, 'createObjectURL').mockImplementation(() => `blob:${FakeSocket.all.length}`);
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
    vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {});
  });
  afterEach(() => {
    mounted?.unmount();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('says when the first image shows', async () => {
    const wrapper = await mount();
    expect(wrapper.emitted('ready')?.at(-1)).toEqual([false]);
    await play(wrapper);
    expect(wrapper.emitted('ready')?.at(-1)).toEqual([true]);
  });

  it('tries once more when go2rtc answers with an error, then gives up', async () => {
    const wrapper = await mount();
    const refuse = () => latest().onmessage!({ data: JSON.stringify({ type: 'error', value: 'mse: timeout' }) });
    refuse();
    expect(wrapper.emitted('error')).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1000);
    expect(FakeSocket.all).toHaveLength(2);
    refuse();
    expect(wrapper.emitted('error')).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(5000);
    expect(FakeSocket.all).toHaveLength(2);
  });

  it('gives up on a stream that never shows an image', async () => {
    const wrapper = await mount();
    await vi.advanceTimersByTimeAsync(11_500);
    expect(FakeSocket.all).toHaveLength(2);
    expect(wrapper.emitted('error')).toBeUndefined();
    await vi.advanceTimersByTimeAsync(11_000);
    expect(wrapper.emitted('error')).toHaveLength(1);
  });

  it('asks again for a frozen stream, not for one that goes on', async () => {
    const wrapper = await mount();
    await play(wrapper);
    for (let second = 0; second < 12; second++) {
      latest().onmessage!({ data: new ArrayBuffer(1) });
      await vi.advanceTimersByTimeAsync(1000);
    }
    expect(FakeSocket.all).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(7500);
    expect(FakeSocket.all).toHaveLength(2);
    expect(wrapper.emitted('ready')?.at(-1)).toEqual([false]);
    expect(wrapper.emitted('error')).toBeUndefined();
  });
});
