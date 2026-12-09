import { lookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';

/*
 * Mail servers an admin may point an account at. Custom hosts and ports are
 * allowed (the business's provider chooses them), but this server must never
 * be turned into a way to reach its own network:
 *
 *   - a host is a DNS name, never an IP literal, so the TLS certificate is
 *     always checked against a name;
 *   - every address the name resolves to must be public (no loopback,
 *     private, link-local, metadata or reserved ranges);
 *   - the connection is made to the address that was checked, with the name
 *     as the TLS server name, so DNS cannot answer differently in between;
 *   - only mail ports and unprivileged ports, never 22, 80, 5432 and the like
 *     below 1024.
 */

const PRIVATE = new BlockList();
for (const [net, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24],
  ['224.0.0.0', 4], ['240.0.0.0', 4],
] as const) PRIVATE.addSubnet(net, bits, 'ipv4');
// No ::ffff:0:0/96 rule: BlockList would match every IPv4 address against it. Mapped addresses are unwrapped below.
for (const [net, bits] of [['::', 127], ['64:ff9b::', 96], ['2001:db8::', 32], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]] as const) {
  PRIVATE.addSubnet(net, bits, 'ipv6');
}

/** Loopback, private, link-local, shared, documentation, reserved or multicast. Not an IP at all counts as private. */
export function isPrivateAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 0) return true;
  const mapped = family === 6 ? /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address)?.[1] : undefined;
  if (mapped) return PRIVATE.check(mapped, 'ipv4');
  return PRIVATE.check(address, family === 6 ? 'ipv6' : 'ipv4');
}

export const MAIL_PORTS = new Set([25, 143, 465, 587, 993, 2525]);

export class MailHostError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MailHostError';
  }
}

const LABEL = /^(?!-)[a-z0-9-]{1,63}(?<!-)$/;

/** A lower-cased host name, or a MailHostError saying why it is refused. */
export function checkHostName(raw: string): string {
  const host = raw.trim().toLowerCase().replace(/\.$/, '');
  if (!host) throw new MailHostError('Enter the server name');
  if (isIP(host.replace(/^\[|\]$/g, ''))) {
    throw new MailHostError('Enter the server by name (such as mail.example.com), not as an IP address, so its certificate can be checked');
  }
  const labels = host.split('.');
  if (host.length > 253 || labels.length < 2 || !labels.every((l) => LABEL.test(l)) || /^\d+$/.test(labels.at(-1)!)) {
    throw new MailHostError(`"${raw.trim().slice(0, 80)}" is not a valid server name`);
  }
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal') || host.endsWith('.lan')) {
    throw new MailHostError('That server name is on a private network; only public mail servers can be used');
  }
  return host;
}

export function checkPort(port: number): number {
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new MailHostError('The port must be a number from 1 to 65535');
  if (port < 1024 && !MAIL_PORTS.has(port)) {
    throw new MailHostError(`Port ${port} is not a mail port. IMAP uses 993 (TLS) or 143 (STARTTLS); SMTP uses 465 (TLS) or 587 (STARTTLS)`);
  }
  return port;
}

export interface ResolvedHost {
  host: string;
  address: string;
  family: 4 | 6;
}

export type HostResolver = (host: string) => Promise<ResolvedHost>;

type Lookup = (host: string, o: { all: true; verbatim: true }) => Promise<{ address: string; family: number }[]>;

/** A resolver that refuses a name if any of its addresses is not public (tests pass their own lookup). */
export function publicHostResolver(lookupAll: Lookup = lookup): HostResolver {
  return async (raw) => resolveWith(lookupAll, raw);
}

/** Resolves a checked name and refuses it if any of its addresses is not public. */
export const resolvePublicHost: HostResolver = publicHostResolver();

async function resolveWith(lookupAll: Lookup, raw: string): Promise<ResolvedHost> {
  const host = checkHostName(raw);
  let addrs: { address: string; family: number }[];
  try {
    addrs = await lookupAll(host, { all: true, verbatim: true });
  } catch {
    throw new MailHostError(`The server name ${host} was not found. Check the spelling with your email provider`);
  }
  if (!addrs.length) throw new MailHostError(`The server name ${host} has no address`);
  if (addrs.some((a) => isPrivateAddress(a.address))) {
    throw new MailHostError(`${host} points to a private or internal address; only public mail servers can be used`);
  }
  // IPv4 first: some hosts publish IPv6 addresses their mail service does not answer on.
  const pick = addrs.find((a) => a.family === 4) ?? addrs[0]!;
  return { host, address: pick.address, family: pick.family === 6 ? 6 : 4 };
}
