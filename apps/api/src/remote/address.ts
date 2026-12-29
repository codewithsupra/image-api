import ipaddr from "ipaddr.js";

// All public IPv6 addresses are in this block. The library refuses the known
// special ranges; this also refuses space that has not been assigned yet.
const PUBLIC_IPV6 = ipaddr.parseCIDR("2000::/3");

/** True only for ordinary internet addresses. Anything unusual is refused. */
export function isPublicAddress(address: string): boolean {
  if (!ipaddr.isValid(address)) return false;
  const ip = ipaddr.process(address); // Unwraps IPv4 written as IPv6.
  if (ip.range() !== "unicast") return false;
  return ip.kind() === "ipv4" || ip.match(PUBLIC_IPV6);
}
