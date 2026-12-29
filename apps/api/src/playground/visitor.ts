import type { FastifyRequest } from "fastify";
import ipaddr from "ipaddr.js";

/** Behind a hosting provider's proxy, the connection itself comes from the proxy. */
export function clientIp(request: FastifyRequest, header?: string): string {
  const reported = header && request.headers[header];
  return typeof reported === "string" && ipaddr.isValid(reported) ? reported : request.ip;
}

/** One IPv6 customer usually controls a whole /64 block, so count it as one. */
export function visitorKey(ip: string): string {
  const address = ipaddr.process(ip);
  if (address.kind() === "ipv4") return address.toString();
  return `${(address as ipaddr.IPv6).parts
    .slice(0, 4)
    .map((part) => part.toString(16))
    .join(":")}::/64`;
}
