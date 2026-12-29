import { expect, test } from "vitest";
import { isPublicAddress } from "./address.ts";

test.each(["8.8.8.8", "93.184.215.14", "2606:4700:4700::1111", "::ffff:8.8.8.8"])(
  "allows public address %s",
  (address) => expect(isPublicAddress(address)).toBe(true),
);

test.each([
  ["this machine", "127.0.0.1"],
  ["this machine, other form", "127.8.8.8"],
  ["this machine, IPv6", "::1"],
  ["any address", "0.0.0.0"],
  ["any address, IPv6", "::"],
  ["private network", "10.0.0.5"],
  ["private network", "172.16.0.1"],
  ["private network", "192.168.1.1"],
  ["private network, IPv6", "fd00::1"],
  ["private network, old IPv6", "fec0::1"],
  ["cloud metadata", "169.254.169.254"],
  ["cloud metadata, IPv6", "fd00:ec2::254"],
  ["link-local, IPv6", "fe80::1"],
  ["shared provider network", "100.64.0.1"],
  ["protocol assignments", "192.0.0.1"],
  ["documentation", "192.0.2.1"],
  ["benchmarking", "198.18.0.1"],
  ["multicast", "224.0.0.1"],
  ["multicast, IPv6", "ff02::1"],
  ["reserved", "240.0.0.1"],
  ["broadcast", "255.255.255.255"],
  ["internal IPv4 inside IPv6 (mapped)", "::ffff:127.0.0.1"],
  ["internal IPv4 inside IPv6 (mapped, hex)", "::ffff:7f00:1"],
  ["internal IPv4 inside IPv6 (compatible)", "::127.0.0.1"],
  ["internal IPv4 inside IPv6 (translated)", "64:ff9b::7f00:1"],
  ["internal IPv4 inside IPv6 (local translation)", "64:ff9b:1::7f00:1"],
  ["internal IPv4 inside IPv6 (6to4)", "2002:7f00:1::"],
  ["internal IPv4 inside IPv6 (Teredo)", "2001:0:7f00:1::"],
  ["unassigned, IPv6", "4000::1"],
  ["not an address", "example.com"],
  ["empty", ""],
])("blocks %s: %s", (_name, address) => expect(isPublicAddress(address)).toBe(false));
