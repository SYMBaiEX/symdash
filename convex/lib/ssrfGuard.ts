/**
 * SSRF guard for server-side fetch() to URLs a user can influence — the
 * workflow HTTP / api_request node, custom integration provider endpoints, etc.
 *
 * Rejects anything that isn't a public http(s) URL: non-http schemes, and hosts
 * that are loopback / link-local / private (RFC1918) / CGNAT / cloud-metadata.
 * It is PATTERN-based (the Convex runtime can't resolve DNS), so it blocks
 * literal internal IPs and obvious internal hostnames but cannot stop
 * DNS-rebinding on its own — pair with an egress allowlist for stronger
 * guarantees. Throws on a blocked URL; returns the parsed URL otherwise.
 */
export function assertPublicHttpUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("Blocked URL: not a valid absolute URL");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new Error(`Blocked URL: scheme "${url.protocol}" is not allowed`);
  }
  const host = url.hostname
    .toLowerCase()
    .replace(/^\[/, "")
    .replace(/\]$/, "")
    .replace(/\.$/, ""); // strip a trailing dot ("localhost." resolves like "localhost")
  if (isBlockedHost(host)) {
    throw new Error(`Blocked URL: ${url.hostname} is not a public address`);
  }
  return url;
}

function isBlockedHost(host: string): boolean {
  // Internal hostnames.
  if (
    host === "localhost" ||
    host === "metadata" ||
    host === "metadata.google.internal" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  ) {
    return true;
  }
  // IPv6 loopback / unspecified / unique-local (fc/fd) / link-local (fe80), and
  // ALL IPv4-mapped IPv6 (::ffff:…) — both the dotted and compressed-hex forms
  // (e.g. ::ffff:a9fe:a9fe == 169.254.169.254), which runtimes resolve to the
  // embedded IPv4.
  if (
    host === "::1" ||
    host === "::" ||
    host.startsWith("::ffff:") ||
    host.startsWith("fc") ||
    host.startsWith("fd") ||
    host.startsWith("fe80")
  ) {
    return true;
  }
  // IPv4-mapped IPv6 (e.g. ::ffff:127.0.0.1) — catch the embedded literal.
  const v4 = host.match(/(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (v4) {
    const o = v4.slice(1).map(Number);
    if (o.some((n) => n > 255)) return true;
    const [a, b] = o;
    if (a === 0 || a === 10 || a === 127) return true; // this-net / private / loopback
    if (a === 169 && b === 254) return true; // link-local incl. 169.254.169.254 metadata
    if (a === 172 && b >= 16 && b <= 31) return true; // private
    if (a === 192 && b === 168) return true; // private
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a >= 224) return true; // multicast / reserved
  }
  return false;
}
