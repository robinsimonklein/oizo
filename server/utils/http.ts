// Wikimedia asks for a User-Agent that says who is calling (https://meta.wikimedia.org/wiki/User-Agent_policy); the
// other services are told the same.
const USER_AGENT = 'oizo/1.0 (self-hosted bird feeder application)';

/**
 * Asks an outside service, saying who is calling. Throws when it does not answer within `timeout`, or when it refuses:
 * "<name> answered <status>", which the list of the jobs reads back (`reason` in `jobs.ts`).
 */
export const fetchService = async (
  name: string,
  url: string | URL,
  { timeout = 15_000, headers }: { timeout?: number; headers?: Record<string, string> } = {},
) => {
  const response = await fetch(url, {
    headers: { 'user-agent': USER_AGENT, ...headers },
    signal: AbortSignal.timeout(timeout),
  });
  if (!response.ok) throw new Error(`${name} answered ${response.status}`);
  return response;
};
