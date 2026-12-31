import { beforeEach, describe, expect, it, vi } from 'vitest';

const signInAs = (id: string | null) => {
  useState('auth:session').value = id && { user: { id, name: id, role: 'user' }, session: {} };
};

let fetches = 0;
/** A fetch as a page starts it: nothing yet, then what the server answers. */
const open = (by: unknown[] | null = [1], options: Omit<KeptOptions, 'by'> = {}) => {
  let respond: (_value: string[]) => void;
  const { data, known, status } = useKeptAsyncData<string[]>(
    `birds-${++fetches}`,
    () => new Promise(resolve => (respond = resolve)),
    { default: () => [], kept: { as: 'birds', by: () => by, ...options } },
  );
  const answer = async (value: string[]) => {
    await vi.waitFor(() => expect(respond).toBeDefined());
    respond(value);
    await vi.waitFor(() => expect(status.value).toBe('success'));
    await nextTick();
  };
  return { data, known, answer };
};

const inApp = <T>(run: () => T) => useNuxtApp().runWithContext(run) as T;

beforeEach(() => {
  signInAs('me');
  forgetKept();
});

describe('the last answers known', () => {
  it.each([{ session: false }, { session: true }])('stand in for the next one ($session)', async options => {
    const first = inApp(() => open([1], options));
    expect(first.known.value).toBe(false);
    await first.answer(['robin']);
    expect(first.known.value).toBe(true);

    const second = inApp(() => open([1], options));
    expect(second.known.value).toBe(true);
    expect(second.data.value).toEqual(['robin']);
    await second.answer(['wren']);
    expect(second.data.value).toEqual(['wren']);
    expect(inApp(() => open([1], options)).data.value).toEqual(['wren']);
  });

  it('only stand for the same account, the same site and the same build', async () => {
    await inApp(() => open()).answer(['robin']);
    expect(inApp(() => open([2])).known.value).toBe(false);

    signInAs('someone else');
    expect(inApp(() => open()).known.value).toBe(false);

    signInAs('me');
    await inApp(() => open()).answer(['robin']);
    expect(inApp(() => open()).known.value).toBe(true);
    const { app } = useRuntimeConfig();
    const build = app.buildId;
    app.buildId = 'the next version';
    expect(inApp(() => open()).known.value).toBe(false);
    app.buildId = build;
  });

  it('are not kept when narrowed down, nor shown when too old', async () => {
    await inApp(() => open(null)).answer(['robin']);
    expect(inApp(() => open()).known.value).toBe(false);

    await inApp(() => open()).answer(['robin']);
    expect(inApp(() => open([1], { maxAge: 0 })).known.value).toBe(false);
  });

  it('leave the device with the account, even those that arrive late', async () => {
    const page = inApp(() => open());
    await page.answer(['robin']);
    const late = inApp(() => open());

    // `plugins/auth.ts` watches the session.
    signInAs(null);
    expect(Object.keys(localStorage).filter(key => key.startsWith('oizo:kept:'))).toEqual([]);
    await late.answer(['wren']);
    expect(Object.keys(localStorage).filter(key => key.startsWith('oizo:kept:'))).toEqual([]);
  });
});
