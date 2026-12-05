/**
 * URL and address validation for governed egress (ADR-0037, ticket #50).
 *
 * Two independent checks protect every call and every redirect hop:
 *  1. the URL itself — HTTPS only, the default port only, no embedded
 *     credentials, so a model-supplied string cannot choose a scheme, a port or
 *     an authenticated connection;
 *  2. the resolved address — every A/AAAA answer is checked against a denylist of
 *     loopback, private, carrier-grade NAT, link-local (including the cloud
 *     metadata address), multicast, reserved and unspecified ranges. The caller
 *     then connects to the validated address (resolution pinned), so a name that
 *     re-resolves between the check and the connect cannot rebind it.
 *
 * The IP parsing is deliberately local and dependency-free: a private range must
 * never slip through because a helper library disagreed about a mapped form.
 */

import dns from "node:dns/promises";
import net from "node:net";
import { EgressError } from "./types";
import type { EgressResolvedAddress, HostResolver } from "./types";

/** The only scheme and port the governed port will ever use. */
const ALLOWED_SCHEME = "https:";
const ALLOWED_PORT = "443";

const IPV4_PARTS = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
const IPV6_GROUP = /^[0-9a-f]{1,4}$/;

/** Validates the URL shape of one call; throws a typed refusal otherwise. */
export function validateEgressUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new EgressError("invalid_url", `"${raw}" is not an absolute URL.`);
  }
  if (url.protocol !== ALLOWED_SCHEME) {
    throw new EgressError(
      "insecure_scheme",
      `Network access is HTTPS only; "${url.protocol}" is refused.`,
      { details: { scheme: url.protocol } },
    );
  }
  if (url.username !== "" || url.password !== "") {
    throw new EgressError("url_has_credentials", "A URL with embedded credentials is refused.");
  }
  if (url.port !== "" && url.port !== ALLOWED_PORT) {
    throw new EgressError("nonstandard_port", `Only the default HTTPS port is allowed; "${url.port}" is refused.`);
  }
  if (url.hostname === "") {
    throw new EgressError("invalid_url", "The URL has no host.");
  }
  return url;
}

function parseIpv4(value: string): number[] | null {
  const match = IPV4_PARTS.exec(value);
  if (!match) return null;
  const parts = match.slice(1).map((part) => Number(part));
  if (parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return null;
  return parts;
}

/** Expands an IPv6 address to eight 16-bit groups, or null when malformed. */
function parseIpv6(value: string): number[] | null {
  let text = value.trim().toLowerCase();
  if (text.startsWith("[") && text.endsWith("]")) text = text.slice(1, -1);
  if (!text.includes(":")) return null;
  // An embedded IPv4 suffix is two IPv6 groups.
  if (text.includes(".")) {
    const lastColon = text.lastIndexOf(":");
    if (lastColon === -1) return null;
    const v4 = parseIpv4(text.slice(lastColon + 1));
    if (v4 === null) return null;
    text = `${text.slice(0, lastColon)}:${((v4[0] << 8) | v4[1]).toString(16)}:${((v4[2] << 8) | v4[3]).toString(16)}`;
  }
  const halves = text.split("::");
  if (halves.length > 2) return null;
  const head = halves[0] === "" ? [] : halves[0].split(":");
  const tail = halves.length === 2 && halves[1] !== "" ? halves[1].split(":") : [];
  const missing = 8 - head.length - tail.length;
  if (halves.length === 2) {
    if (missing < 1) return null;
  } else if (head.length !== 8) {
    return null;
  }
  const groups = [...head, ...Array.from({ length: Math.max(0, missing) }, () => "0"), ...tail];
  if (groups.length !== 8 || groups.some((group) => !IPV6_GROUP.test(group))) return null;
  return groups.map((group) => parseInt(group, 16));
}

const IPV4_DENYLIST: Array<{ base: number[]; prefix: number; label: string }> = [
  { base: [0, 0, 0, 0], prefix: 8, label: "unspecified/current-network" },
  { base: [10, 0, 0, 0], prefix: 8, label: "RFC 1918 private" },
  { base: [100, 64, 0, 0], prefix: 10, label: "carrier-grade NAT" },
  { base: [127, 0, 0, 0], prefix: 8, label: "loopback" },
  { base: [169, 254, 0, 0], prefix: 16, label: "link-local/metadata" },
  { base: [172, 16, 0, 0], prefix: 12, label: "RFC 1918 private" },
  { base: [192, 0, 0, 0], prefix: 24, label: "IETF protocol assignments" },
  { base: [192, 0, 2, 0], prefix: 24, label: "documentation" },
  { base: [192, 88, 99, 0], prefix: 24, label: "6to4 relay anycast" },
  { base: [192, 168, 0, 0], prefix: 16, label: "RFC 1918 private" },
  { base: [198, 18, 0, 0], prefix: 15, label: "benchmarking" },
  { base: [198, 51, 100, 0], prefix: 24, label: "documentation" },
  { base: [203, 0, 113, 0], prefix: 24, label: "documentation" },
  { base: [224, 0, 0, 0], prefix: 4, label: "multicast" },
  { base: [240, 0, 0, 0], prefix: 4, label: "reserved" },
];

function deniedIpv4(parts: number[]): string | null {
  const value = ((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0;
  for (const range of IPV4_DENYLIST) {
    const base = ((range.base[0] << 24) | (range.base[1] << 16) | (range.base[2] << 8) | range.base[3]) >>> 0;
    const mask = range.prefix === 0 ? 0 : (0xffffffff << (32 - range.prefix)) >>> 0;
    if ((value & mask) === (base & mask)) return range.label;
  }
  return null;
}

function deniedIpv6(groups: number[]): string | null {
  const g = groups;
  const isZero = (from: number, to: number) => g.slice(from, to).every((group) => group === 0);
  // IPv4-mapped `::ffff:a.b.c.d` and the deprecated IPv4-compatible `::a.b.c.d`
  // are unwrapped to the IPv4 form so a mapped private address cannot pass.
  if (isZero(0, 5) && (g[5] === 0xffff || g[5] === 0)) {
    const v4 = [(g[6] >> 8) & 0xff, g[6] & 0xff, (g[7] >> 8) & 0xff, g[7] & 0xff];
    const denied = deniedIpv4(v4);
    if (denied !== null) return `IPv4-mapped ${denied}`;
  }
  if (isZero(0, 8)) return "unspecified";
  if (isZero(0, 7) && g[7] === 1) return "loopback";
  if ((g[0] & 0xfe00) === 0xfc00) return "IPv6 unique-local";
  if ((g[0] & 0xffc0) === 0xfe80) return "IPv6 link-local";
  if ((g[0] & 0xff00) === 0xff00) return "IPv6 multicast";
  if (g[0] === 0x2001 && g[1] === 0x0db8) return "IPv6 documentation";
  if (g[0] === 0x0100 && isZero(1, 8)) return "IPv6 discard";
  // 6to4 `2002:<v4>:...` embeds an IPv4 address; unwrap it too.
  if (g[0] === 0x2002) {
    const v4 = [(g[1] >> 8) & 0xff, g[1] & 0xff, (g[2] >> 8) & 0xff, g[2] & 0xff];
    const denied = deniedIpv4(v4);
    if (denied !== null) return `6to4 ${denied}`;
  }
  return null;
}

/**
 * True when an address (IPv4 or IPv6) is in a range a Tool may never reach.
 * Returns the human-readable range label when denied, null when allowed.
 */
export function deniedAddressReason(address: string): string | null {
  const ipv4 = parseIpv4(address);
  if (ipv4 !== null) return deniedIpv4(ipv4);
  const ipv6 = parseIpv6(address);
  if (ipv6 !== null) return deniedIpv6(ipv6);
  // An address the parser does not understand is refused, never allowed.
  return "unparseable";
}

/** The default resolver: the operating system's A/AAAA lookup. */
export const systemHostResolver: HostResolver = async (hostname) => {
  const answers = await dns.lookup(hostname, { all: true, verbatim: true });
  return answers.map((answer) => ({ address: answer.address, family: answer.family }));
};

/**
 * Resolves a hostname and validates **every** answer. A host with any denied
 * answer is refused entirely, and the returned address is the one the connection
 * is pinned to.
 */
export async function resolveAndValidateHost(
  hostname: string,
  options: { resolver?: HostResolver; allowPrivate?: boolean } = {},
): Promise<EgressResolvedAddress> {
  const bare = hostname.startsWith("[") && hostname.endsWith("]") ? hostname.slice(1, -1) : hostname;
  const literalFamily = net.isIP(bare);
  if (literalFamily !== 0) {
    const denied = options.allowPrivate === true ? null : deniedAddressReason(bare);
    if (denied !== null) {
      throw new EgressError("address_denied", `The address ${bare} is in a denied range (${denied}).`);
    }
    return { address: bare, family: literalFamily };
  }
  const resolver = options.resolver ?? systemHostResolver;
  let answers: EgressResolvedAddress[];
  try {
    answers = await resolver(bare);
  } catch (error) {
    throw new EgressError(
      "dns_failed",
      `The host "${bare}" could not be resolved (${error instanceof Error ? error.message : String(error)}).`,
      { retryable: true },
    );
  }
  if (answers.length === 0) {
    throw new EgressError("dns_failed", `The host "${bare}" resolved to no addresses.`, { retryable: true });
  }
  for (const answer of answers) {
    const denied = options.allowPrivate === true ? null : deniedAddressReason(answer.address);
    if (denied !== null) {
      throw new EgressError(
        "address_denied",
        `The host "${bare}" resolves to ${answer.address}, which is in a denied range (${denied}).`,
      );
    }
  }
  // Prefer IPv4 so a dual-stack host does not depend on the resolver's ordering.
  return answers.find((answer) => answer.family === 4) ?? answers[0];
}
