import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import http, { type IncomingMessage } from "node:http";
import https from "node:https";
import { isIP, type LookupFunction } from "node:net";
import { promisify } from "node:util";
import { MAX_FILE_BYTES } from "@image-api/shared";
import { ApiError } from "../errors.ts";
import { isPublicAddress } from "./address.ts";

const MAX_REDIRECTS = 3;
const MAX_URL_LENGTH = 2_048;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

export interface DownloaderOptions {
  timeoutMs?: number;
  maxConcurrent?: number;
  // The rest are replaced only in tests, which need to reach a local server.
  resolve?: (hostname: string) => Promise<LookupAddress[]>;
  isAllowedAddress?: (address: string) => boolean;
  isAllowedPort?: (port: string) => boolean;
}

export type Download = (url: string) => Promise<Buffer>;

/**
 * Creates a function that downloads a file from an address given by a user.
 *
 * Users choose where this server connects, so every hop is checked: the domain
 * is looked up once, all its addresses must be public, and the connection goes
 * to exactly those addresses. A second lookup could return a different answer.
 */
export function createDownloader({
  timeoutMs = 10_000,
  maxConcurrent = 5,
  resolve = resolveHostname,
  isAllowedAddress = isPublicAddress,
  isAllowedPort = (port) => port === "", // Empty means the protocol's standard port.
}: DownloaderOptions = {}): Download {
  let active = 0;

  return async function download(input) {
    let url = parseUrl(input);
    if (active >= maxConcurrent) {
      throw new ApiError(503, "too_busy", "Too many downloads are running. Try again shortly.");
    }

    active++;
    const signal = AbortSignal.timeout(timeoutMs); // Covers all redirects together.
    try {
      for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects++) {
        const response = await request(url, await findAddresses(url, signal), signal);
        const status = response.statusCode ?? 0;

        if (REDIRECT_STATUSES.has(status) && response.headers.location) {
          response.destroy();
          url = parseUrl(response.headers.location, url);
          continue;
        }
        if (status !== 200) {
          response.destroy();
          throw new ApiError(422, "download_failed", `The address replied with status ${status}.`);
        }
        return await readBody(response);
      }
      throw new ApiError(422, "download_failed", "The address redirects too many times.");
    } catch (error) {
      if (error instanceof ApiError) throw error;
      if (signal.aborted) {
        throw new ApiError(422, "download_failed", "The download took too long.");
      }
      throw unreachable(error);
    } finally {
      active--;
    }
  };

  function parseUrl(input: string, base?: URL): URL {
    // Parsing also turns disguised addresses such as http://2130706433 into
    // their normal form, so later checks see 127.0.0.1.
    const url = input.length <= MAX_URL_LENGTH ? URL.parse(input, base?.href) : null;
    const isWeb = url?.protocol === "http:" || url?.protocol === "https:";
    if (!url || !isWeb || url.username || url.password || !isAllowedPort(url.port)) {
      throw new ApiError(
        400,
        "invalid_url",
        "The url must be a public http or https address, without a port or password.",
      );
    }
    return url;
  }

  async function findAddresses(url: URL, signal: AbortSignal): Promise<LookupAddress[]> {
    const hostname = url.hostname.replace(/^\[|\]$/g, ""); // IPv6 is written in brackets.
    const family = isIP(hostname);
    const addresses = family
      ? [{ address: hostname, family }]
      : await orAbort(resolve(hostname), signal);

    if (addresses.length === 0 || !addresses.every(({ address }) => isAllowedAddress(address))) {
      throw unreachable(new Error(`Blocked address for ${hostname}`));
    }
    return addresses;
  }
}

/**
 * Blocked, unknown and unresponsive addresses all look the same from outside.
 * Telling them apart would let people map our internal network.
 */
function unreachable(cause: unknown) {
  return new ApiError(
    422,
    "url_unreachable",
    "The address could not be reached. It must be a public website.",
    { cause },
  );
}

function request(url: URL, addresses: LookupAddress[], signal: AbortSignal) {
  // Hands over the addresses we checked instead of looking the domain up again.
  const checkedLookup: LookupFunction = (_hostname, options, callback) => {
    if (options.all) callback(null, addresses);
    else callback(null, addresses[0]!.address, addresses[0]!.family);
  };
  const { get } = url.protocol === "https:" ? https : http;
  return new Promise<IncomingMessage>((resolve, reject) => {
    get(
      url,
      {
        agent: false, // Never reuse a connection made for another request.
        lookup: checkedLookup,
        signal,
        headers: {
          accept: "image/*",
          "accept-encoding": "identity",
          "user-agent": "image-api",
        },
      },
      resolve,
    ).on("error", reject);
  });
}

async function readBody(response: IncomingMessage): Promise<Buffer> {
  const tooLarge = () =>
    new ApiError(
      413,
      "file_too_large",
      `The file is over the ${MAX_FILE_BYTES / 1024 / 1024} MB limit.`,
    );
  if (Number(response.headers["content-length"]) > MAX_FILE_BYTES) {
    response.destroy();
    throw tooLarge();
  }

  // The stated length may be missing or false, so count what really arrives.
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of response as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > MAX_FILE_BYTES) throw tooLarge(); // Leaving the loop closes the connection.
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

const lookupAll = promisify(dnsLookup);
const resolveHostname = (hostname: string) => lookupAll(hostname, { all: true });

/** DNS lookups cannot be cancelled, but we can stop waiting for them. */
function orAbort<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    promise.then(resolve, reject);
  });
}
