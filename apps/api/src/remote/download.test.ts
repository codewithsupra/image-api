import http, { type RequestListener } from "node:http";
import type { AddressInfo } from "node:net";
import { MAX_FILE_BYTES } from "@image-api/shared";
import { afterAll, beforeEach, expect, test, vi } from "vitest";
import { isPublicAddress } from "./address.ts";
import { createDownloader, type DownloaderOptions } from "./download.ts";

// "public.test" plays the part of a website, on 127.0.0.1. The IPv6 server on
// ::1 plays an internal service, which must never receive a request.
let handler: RequestListener;
const website = await listen("127.0.0.1", (request, response) => handler(request, response));
const internalRequests = vi.fn();
const internal = await listen("::1", (_request, response) => {
  internalRequests();
  response.end("secret");
});
const HOSTS: Record<string, string[]> = {
  "public.test": ["127.0.0.1"],
  "internal.test": ["::1"],
  "mixed.test": ["127.0.0.1", "10.0.0.1"],
};

beforeEach(() => {
  internalRequests.mockClear();
  handler = (_request, response) => response.end("image");
});
afterAll(() => {
  website.server.close();
  internal.server.close();
});

const resolve = async (hostname: string) => {
  const addresses = HOSTS[hostname];
  if (!addresses) throw new Error("ENOTFOUND");
  return addresses.map((address) => ({ address, family: address.includes(":") ? 6 : 4 }));
};
const downloader = (options: DownloaderOptions = {}) =>
  createDownloader({
    resolve,
    // The one exception to the real rules, so the pretend website works.
    isAllowedAddress: (address) => address === "127.0.0.1" || isPublicAddress(address),
    isAllowedPort: () => true,
    ...options,
  });
const site = (path = "/") => `http://public.test:${website.port}${path}`;
const redirectTo = (location: string): RequestListener => {
  return (_request, response) => response.writeHead(302, { location }).end();
};

test("downloads a file, naming the original host", async () => {
  let host: string | undefined;
  handler = (request, response) => {
    host = request.headers.host;
    response.end("image");
  };
  expect((await downloader()(site())).toString()).toBe("image");
  expect(host).toBe(`public.test:${website.port}`);
});

test.each([
  "file:///etc/passwd",
  "ftp://example.com/a.jpg",
  "data:image/png;base64,AAAA",
  "gopher://example.com",
  "http://example.com:6379/",
  "https://example.com:80/",
  "http://user:password@example.com/",
  "/photo.jpg",
  "not a url",
  "",
  `https://example.com/${"a".repeat(2048)}`,
])("refuses the URL %s", async (url) => {
  await expect(createDownloader()(url)).rejects.toMatchObject({
    statusCode: 400,
    code: "invalid_url",
  });
});

test.each([
  "http://127.0.0.1/",
  "http://localhost/",
  "http://localhost./",
  "http://169.254.169.254/latest/meta-data/",
  "http://2130706433/", // 127.0.0.1 as one number
  "http://0x7f.0.0.1/", // hexadecimal
  "http://0177.0.0.1/", // octal
  "http://127.1/", // shortened
  "http://127。0。0。1/", // unusual full stops
  "http://0/",
  "http://[::1]/",
  "http://[::ffff:127.0.0.1]/",
  "http://[::ffff:169.254.169.254]/",
])("blocks the internal address %s", async (url) => {
  await expect(createDownloader()(url)).rejects.toMatchObject({ code: "url_unreachable" });
});

test("blocks a domain that points to an internal address", async () => {
  const url = `http://internal.test:${internal.port}/`;
  await expect(downloader()(url)).rejects.toMatchObject({ code: "url_unreachable" });
  expect(internalRequests).not.toHaveBeenCalled();
});

test("blocks a domain if any of its addresses is internal", async () => {
  const url = `http://mixed.test:${website.port}/`;
  await expect(downloader()(url)).rejects.toMatchObject({ code: "url_unreachable" });
});

test("connects to the checked address even if the domain changes afterwards", async () => {
  const changing = vi
    .fn(resolve)
    .mockResolvedValueOnce([{ address: "127.0.0.1", family: 4 }])
    .mockResolvedValue([{ address: "::1", family: 6 }]);
  const file = await downloader({ resolve: changing })(site());
  expect(file.toString()).toBe("image");
  expect(changing).toHaveBeenCalledTimes(1);
});

test("follows a normal redirect, including a relative one", async () => {
  handler = (request, response) =>
    request.url === "/new" ? response.end("moved") : redirectTo("/new")(request, response);
  expect((await downloader()(site("/old"))).toString()).toBe("moved");
});

test.each([
  ["an internal address", () => `http://[::1]:${internal.port}/`, "url_unreachable"],
  ["an internal domain", () => `http://internal.test:${internal.port}/`, "url_unreachable"],
  ["a local file", () => "file:///etc/passwd", "invalid_url"],
])("blocks a redirect to %s", async (_name, location, code) => {
  handler = redirectTo(location());
  await expect(downloader()(site())).rejects.toMatchObject({ code });
  expect(internalRequests).not.toHaveBeenCalled();
});

test("stops after three redirects", async () => {
  let requests = 0;
  handler = (request, response) => {
    requests++;
    redirectTo("/again")(request, response);
  };
  await expect(downloader()(site())).rejects.toMatchObject({ code: "download_failed" });
  expect(requests).toBe(4);
});

test("stops a file that is too large, whatever length it claims", async () => {
  handler = (_request, response) => {
    response.writeHead(200, { "content-length": MAX_FILE_BYTES + 1 });
    response.write("x");
  };
  await expect(downloader()(site())).rejects.toMatchObject({ code: "file_too_large" });

  let sent = 0;
  handler = (_request, response) => {
    const chunk = Buffer.alloc(256 * 1024);
    const send = () => {
      while (!response.destroyed && sent < MAX_FILE_BYTES * 10) {
        sent += chunk.length;
        if (!response.write(chunk)) return void response.once("drain", send);
      }
    };
    send();
  };
  await expect(downloader()(site())).rejects.toMatchObject({ code: "file_too_large" });
  expect(sent).toBeLessThan(MAX_FILE_BYTES * 2);
});

test.each<[string, RequestListener]>([
  ["never replies", () => {}],
  [
    "drips data slowly",
    (_request, response) => {
      const timer = setInterval(() => response.write("x"), 20);
      response.on("close", () => clearInterval(timer));
    },
  ],
])("gives up on a server that %s", async (_name, listener) => {
  handler = listener;
  await expect(downloader({ timeoutMs: 200 })(site())).rejects.toMatchObject({
    code: "download_failed",
    message: "The download took too long.",
  });
});

test("gives up on a domain lookup that never ends", async () => {
  const stuck = downloader({ timeoutMs: 100, resolve: () => new Promise(() => {}) });
  await expect(stuck(site())).rejects.toMatchObject({ code: "download_failed" });
});

test("reports a missing page", async () => {
  handler = (_request, response) => response.writeHead(404).end();
  await expect(downloader()(site())).rejects.toMatchObject({
    code: "download_failed",
    message: expect.stringContaining("404"),
  });
});

test("blocked, unknown and unresponsive addresses give the same answer", async () => {
  const closedPort = 1;
  const errors = await Promise.all(
    [
      `http://internal.test:${internal.port}/`,
      "http://unknown.test/",
      `http://public.test:${closedPort}/`,
    ].map((url) =>
      downloader()(url).catch(({ statusCode, code, message }) => [statusCode, code, message]),
    ),
  );
  expect(new Set(errors.map(String)).size).toBe(1);
});

test("limits downloads at the same time, then recovers", async () => {
  const waiting: http.ServerResponse[] = [];
  handler = (_request, response) => void waiting.push(response);
  const download = downloader({ maxConcurrent: 2 });
  const running = [download(site()), download(site())];
  await expect(download(site())).rejects.toMatchObject({ statusCode: 503, code: "too_busy" });

  await vi.waitFor(() => expect(waiting).toHaveLength(2));
  waiting.forEach((response) => response.end("image"));
  await Promise.all(running);
  handler = (_request, response) => response.end("image");
  expect((await download(site())).toString()).toBe("image");
});

async function listen(host: string, listener: RequestListener) {
  const server = http.createServer(listener);
  await new Promise<void>((done) => server.listen(0, host, done));
  return { server, port: (server.address() as AddressInfo).port };
}
