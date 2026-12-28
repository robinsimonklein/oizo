import type { AppStatus } from '../../shared/utils/status';

export type ConnectionProblem = {
  id: 'frigateOff' | 'frigateDown' | 'brokerOff' | 'brokerDown';
  /** Why it does not answer. Left out when nothing is configured: there is nothing to answer. */
  error?: string;
};

/**
 * What keeps Oizo from receiving anything: Frigate or the broker, not configured or no longer answering. A broker
 * being connected to is neither: the server says it is unreachable as soon as an attempt fails.
 */
export const connectionProblems = ({ frigate, broker }: Pick<AppStatus, 'frigate' | 'broker'>): ConnectionProblem[] => [
  ...(!frigate
    ? [{ id: 'frigateOff' as const }]
    : frigate.ok
      ? []
      : [{ id: 'frigateDown' as const, error: frigate.error }]),
  ...(broker.state === 'off'
    ? [{ id: 'brokerOff' as const }]
    : broker.state === 'error'
      ? [{ id: 'brokerDown' as const, error: broker.error ?? undefined }]
      : []),
];
