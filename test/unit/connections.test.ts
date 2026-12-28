import { describe, expect, it } from 'vitest';
import { connectionProblems } from '../../app/utils/connections';
import type { BrokerStatus } from '../../shared/utils/status';

const frigate = { ok: true as const, version: '0.17.1', cameras: ['garden'] };
const broker = (state: BrokerStatus['state'], error: string | null = null) => ({ state, error, lastMessageAt: null });

describe('the connections to Frigate and the broker', () => {
  it('says nothing when both answer', () => {
    expect(connectionProblems({ frigate, broker: broker('connected') })).toEqual([]);
  });

  it('tells what is not configured from what does not answer', () => {
    expect(connectionProblems({ frigate: null, broker: broker('off') })).toEqual([
      { id: 'frigateOff' },
      { id: 'brokerOff' },
    ]);
    expect(
      connectionProblems({ frigate: { ok: false, error: 'Address unreachable.' }, broker: broker('error', 'refused') }),
    ).toEqual([
      { id: 'frigateDown', error: 'Address unreachable.' },
      { id: 'brokerDown', error: 'refused' },
    ]);
  });

  it('does not blame a broker still being connected to', () => {
    expect(connectionProblems({ frigate, broker: broker('connecting') })).toEqual([]);
  });
});
