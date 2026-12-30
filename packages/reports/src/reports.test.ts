import { spawn } from "node:child_process";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { text } from "node:stream/consumers";
import { pino } from "pino";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { cleanText } from "./clean.ts";
import { createLimit, startReporting } from "./index.ts";

// Stands in for Sentry and keeps whatever a program sends.
const received: string[] = [];
const server = createServer(async (request, response) => {
  received.push(await text(request));
  response.end("{}");
});
beforeAll(() => new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve)));
afterAll(() => new Promise((resolve) => server.close(resolve)));
beforeEach(() => void received.splice(0));

/** Runs a small program with real reporting, as a crash would end the tests. */
async function run(code: string) {
  const { port } = server.address() as AddressInfo;
  const program = `
    import { pino } from "pino";
    import { finishReporting, startReporting } from "./src/index.ts";
    const dsn = "http://key@127.0.0.1:${port}/1";
    const hooks = startReporting({ dsn, program: "worker", release: "abc" });
    const log = pino({ hooks });
    ${code}`;
  const child = spawn(process.execPath, ["--input-type=module", "-e", program], {
    cwd: `${import.meta.dirname}/..`,
  });
  const output = text(child.stdout);
  const exitCode = await new Promise((resolve) => child.once("exit", resolve));
  const events = received
    .flatMap((envelope) => envelope.split("\n").map((line) => JSON.parse(line || "null")))
    .filter((item) => item?.exception);
  return { exitCode, output: await output, events, raw: received.join("\n") };
}

it("reports what is logged as an error, and only that", async () => {
  const { events, output } = await run(`
    log.info("fine");
    log.warn({ err: new Error("a damaged image") }, "request refused");
    function convert() { throw new TypeError("broken"); }
    try { convert(); } catch (err) { log.child({ jobId: "1" }).error({ err }, "job failed"); }
    await finishReporting();`);
  expect(events).toHaveLength(1);
  expect(events[0]).toMatchObject({
    release: "abc",
    environment: "production",
    tags: { program: "worker", log: "job failed" },
    exception: { values: [{ type: "TypeError", value: "broken" }] },
  });
  expect(events[0].exception.values[0].stacktrace.frames.at(-1).function).toBe("convert");
  expect(output.trim().split("\n")).toHaveLength(3); // The logs stay complete.
});

it("never sends private details, not even from the cause of an error", async () => {
  const { events, raw } = await run(`
    const cause = new Error("connect postgres://admin:hunter2@db.example.com/x from 203.0.113.9");
    const err = new Error("Failed query: insert into accounts\\nparams: octocat,secret-value", { cause });
    err.request = { cookie: "session=abc" };
    log.error({ err, email: "person@example.com" }, "request failed");
    await finishReporting();`);
  expect(events[0].exception.values).toHaveLength(2);
  expect(raw).toContain("Failed query: insert into accounts");
  for (const secret of ["hunter2", "octocat", "secret-value", "203.0.113", "session=", "person@"]) {
    expect(raw).not.toContain(secret);
  }
  expect(raw).not.toContain((await import("node:os")).hostname());
});

it.each([
  ["a crash", `setTimeout(() => { throw new Error("crash"); });`],
  ["a forgotten rejection", `void Promise.reject(new Error("crash"));`],
])("reports %s, and the program still stops", async (_name, code) => {
  const { events, exitCode } = await run(`${code} setInterval(() => {}, 1_000);`);
  expect(events[0].exception.values[0].value).toBe("crash");
  expect(exitCode).not.toBe(0);
});

it("still logs without an address", () => {
  const lines: string[] = [];
  const hooks = startReporting({ program: "api" });
  pino({ hooks }, { write: (line) => void lines.push(line) }).error("broken");
  expect(lines).toHaveLength(1);
});

it("sends a repeated problem once an hour, and few in total", () => {
  const isNew = createLimit(2);
  expect(["a", "a", "b", "c"].map((kind) => isNew(kind, 0))).toEqual([true, false, true, false]);
  expect(isNew("a", 60 * 60_000 - 1)).toBe(false);
  expect(isNew("a", 60 * 60_000)).toBe(true);
});

it.each([
  ["key ik_AbC123_xyz-9 refused", "key [hidden] refused"],
  ["Authorization: Bearer abc.def", "Authorization: Bearer [hidden]"],
  ["GET https://files.example.com/a.jpg?sig=1 failed", "GET https://[hidden] failed"],
  ["mail to someone@example.com", "mail to [hidden]"],
  [`token ${"a1".repeat(20)}`, "token [hidden]"],
  ["Cannot read properties of undefined", "Cannot read properties of undefined"],
])("cleans %j", (before, after) => expect(cleanText(before)).toBe(after));
