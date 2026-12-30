import { getMetrics, jobs } from "@image-api/db";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { connectServices } from "../../../tests/services.ts";

let services: Awaited<ReturnType<typeof connectServices>>;
beforeAll(async () => {
  services = await connectServices();
});
afterAll(async () => {
  await services.db.delete(jobs);
  await services.close();
});
beforeEach(async () => {
  await services.db.delete(jobs);
});

const NOW = new Date("2026-06-15T12:00:00Z");
const at = (secondsAgo: number) => new Date(NOW.getTime() - secondsAgo * 1_000);

/** Adds a job directly: these tests are about reading, not about credits. */
const addJob = (values: Partial<typeof jobs.$inferInsert>) =>
  services.db.insert(jobs).values({
    accountId: services.accountId,
    options: { format: "webp", quality: 80 } as never,
    inputKey: "inputs/x",
    inputFormat: "jpeg",
    inputBytes: 1,
    inputWidth: 1,
    inputHeight: 1,
    createdAt: at(60),
    ...values,
  });

/** Finished after waiting and converting for this many seconds. */
const addFinished = (waited: number, converted: number, values = {}) =>
  addJob({
    status: "completed",
    createdAt: at(1_000),
    startedAt: at(1_000 - waited),
    finishedAt: at(1_000 - waited - converted),
    ...values,
  });

it("has nothing to show before the first image", async () => {
  expect(await getMetrics(services.db, NOW)).toEqual({
    queue: { waiting: 0, converting: 0 },
    lastDay: { converted: 0, failed: 0, failedByUs: 0, times: null },
  });
});

it("counts waiting images however old, and finished ones for a day", async () => {
  await addJob({ createdAt: at(200_000) });
  await addJob({});
  await addJob({ status: "processing", startedAt: at(1) });
  await addFinished(1, 2);
  await addFinished(1, 2, { createdAt: at(90_000) });
  await addJob({ status: "failed", errorCode: "corrupt_image" });
  await addJob({ status: "failed", errorCode: "internal_error" });
  expect(await getMetrics(services.db, NOW)).toMatchObject({
    queue: { waiting: 2, converting: 1 },
    lastDay: { converted: 1, failed: 2, failedByUs: 1 },
  });
});

it("separates waiting from converting, and typical images from slow ones", async () => {
  // Waits of 0 to 100 seconds, each converted in 2 seconds.
  await Promise.all(Array.from({ length: 101 }, (_, waited) => addFinished(waited, 2)));
  const { lastDay } = await getMetrics(services.db, NOW);
  expect(lastDay.times).toEqual({
    waiting: { typical: 50_000, slow: 95_000 },
    converting: { typical: 2_000, slow: 2_000 },
    total: { typical: 52_000, slow: 97_000 },
  });
});

it("leaves out jobs without a start time, and never shows a negative time", async () => {
  await addFinished(500, 100, { startedAt: null });
  expect((await getMetrics(services.db, NOW)).lastDay).toMatchObject({ converted: 1, times: null });
  await addFinished(-3, 5);
  expect((await getMetrics(services.db, NOW)).lastDay.times!.waiting).toEqual({
    typical: 0,
    slow: 0,
  });
});

it("is public, but asks the database only once every few seconds", async () => {
  const app = await services.buildApp({ as: null });
  const read = () => app.inject({ url: "/metrics", headers: { origin: "http://web.test" } });
  const waiting = async () => (await read()).json().queue.waiting;

  const first = await Promise.all([read(), read(), read()]);
  expect(first.map((r) => r.statusCode)).toEqual([200, 200, 200]);
  expect(first[0].headers["access-control-allow-origin"]).toBe("http://web.test");
  await addJob({});
  expect(await waiting()).toBe(0);

  const later = Date.now() + 6_000;
  const clock = vi.spyOn(Date, "now").mockReturnValue(later);
  expect(await waiting()).toBe(1);
  clock.mockRestore();
});

it("recovers straight after a failure", async () => {
  let isDown = true;
  const db = new Proxy(services.db, {
    get(target, name) {
      if (name === "select" && isDown) throw new Error("down");
      return Reflect.get(target, name);
    },
  });
  const app = await services.buildApp({ as: null, db });
  expect((await app.inject("/metrics")).statusCode).toBe(500);
  isDown = false;
  expect((await app.inject("/metrics")).statusCode).toBe(200);
});
