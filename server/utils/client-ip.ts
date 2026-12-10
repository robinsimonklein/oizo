import { BlockList, isIP } from 'node:net';

/**
 * Parses `OIZO_TRUSTED_PROXIES`: addresses or CIDR ranges, separated by commas or spaces. Invalid entries are ignored.
 * Exported for tests.
 */
export const parseTrustedProxies = (value: string) => {
  const list = new BlockList();
  let count = 0;
  for (const entry of value.split(/[\s,]+/).filter(Boolean)) {
    const [address = '', prefix] = entry.split('/');
    const version = isIP(address);
    if (!version) continue;
    const type = version === 6 ? 'ipv6' : 'ipv4';
    try {
      if (prefix === undefined) list.addAddress(address, type);
      else list.addSubnet(address, Number(prefix), type);
      count++;
    } catch {
      // Invalid prefix length: ignored.
    }
  }
  return count ? list : undefined;
};

// IPv4 seen through an IPv6 socket (`::ffff:192.168.1.10`), which better-auth would not read as an address.
const unmapped = (address: string) => address.replace(/^::ffff:(?=\d+\.\d+\.\d+\.\d+$)/i, '');

const contains = (list: BlockList, address: string) => {
  const plain = unmapped(address);
  const version = isIP(plain);
  return !!version && list.check(plain, version === 6 ? 'ipv6' : 'ipv4');
};

/**
 * The client's address, used to rate-limit sign-in attempts. Without trusted proxies it is the connection's address:
 * an `X-Forwarded-For` sent by the client itself is ignored. With trusted proxies, the chain is walked from the right
 * (the connection, then each address its proxies appended) and the first address that is not a trusted proxy wins.
 */
export const clientAddress = (connection: string, forwardedFor: string | null, trusted: BlockList | undefined) => {
  if (!trusted || !contains(trusted, connection)) return unmapped(connection);
  const chain = (forwardedFor ?? '')
    .split(',')
    .map(entry => entry.trim())
    .filter(Boolean);
  let client = connection;
  for (const address of chain.reverse()) {
    if (!isIP(unmapped(address))) break;
    client = unmapped(address);
    if (!contains(trusted, address)) break;
  }
  return unmapped(client);
};
