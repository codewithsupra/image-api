import { spawn } from "node:child_process";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import { makeTestImage } from "@image-api/images/testing";
import { enqueueJob } from "@image-api/queue";
import { LEASE_MS, MAX_ATTEMPTS } from "@image-api/shared";
import { sql } from "drizzle-orm";
import { afterEach, beforeEach, expect, test } from "vitest";
import { connectServices, isFinished } from "../../../tests/services.ts";
import { claimAttempt, failAttempt } from "./attempts.ts";
import { processJob } from "./process-job.ts";
import { recoverJobs } from "./recover.ts";
import { createImageWorker } from "./worker.ts";

type Services = Awaited<ReturnType<typeof connectServices>>;
let services: Services;
let worker: ReturnType<typeof createImageWorker> | undefined;

beforeEach(async () => {
  services = await connectServices();
});
afterEach(async () => {
  await worker?.close();
  worker = undefined;
  await services.close();
});

const startWorker = () => {
  worker = createImageWorker(services, services.redis, services.prefix);
};
/** A moment when the lease of any job started now has run out. */
const afterLease = () => new Date(Date.now() + LEASE_MS + 1_000);

test("a job saved just before the API crashed is picked up", async () => {
  startWorker();
  const { id } = await services.submitJob(await makeTestImage(50, 50)); // Never queued.
  expect(await recoverJobs(services)).toMatchObject({ requeued: 1 });
  expect(await services.waitFor(id, isFinished)).toMatchObject({
    status: "completed",
    attempts: 1,
  });
});

test("queued jobs survive Redis losing all its data", async () => {
  const image = await makeTestImage(50, 50);
  const created = await Promise.all([1, 2, 3].map(() => services.submitJob(image)));
  for (const job of created) await enqueueJob(services.db, services.queue, job);
  await services.wipeRedis();
  expect(await services.queue.getWaitingCount()).toBe(0);

  await recoverJobs(services, new Date(Date.now() + 61_000));
  startWorker();
  for (const { id } of created) {
    expect((await services.waitFor(id, isFinished)).status).toBe("completed");
  }
});

test("a job finishes after its worker is force-stopped part-way through", async () => {
  // Encoding takes about a second: long enough to interrupt, even on a fast machine.
  const job = await services.submitJob(await makeTestImage(1600, 1200), { format: "avif" });
  await enqueueJob(services.db, services.queue, job);

  const child = spawn(process.execPath, [fileURLToPath(new URL("./index.ts", import.meta.url))], {
    stdio: "ignore",
    env: {
      ...process.env,
      DATABASE_URL: services.databaseUrl,
      REDIS_URL: process.env.TEST_REDIS_URL,
      S3_BUCKET: process.env.TEST_S3_BUCKET,
      QUEUE_PREFIX: services.prefix,
    },
  });
  await services.waitFor(job.id, ({ status }) => status === "processing");
  const exited = once(child, "exit");
  child.kill("SIGKILL");
  await exited;
  expect((await services.getJob(job.id)).status).toBe("processing"); // Stuck.

  expect(await recoverJobs(services, afterLease())).toMatchObject({ released: 1, requeued: 1 });
  startWorker();
  expect(await services.waitFor(job.id, isFinished)).toMatchObject({
    status: "completed",
    attempts: 2,
  });
}, 60_000);

test("a brief storage problem is retried after a pause", async () => {
  const job = await services.submitJob(await makeTestImage(50, 50));
  let calls = 0;
  const flaky: typeof services.storage = {
    ...services.storage,
    get: (key) =>
      ++calls === 1 ? Promise.reject(new Error("storage is down")) : services.storage.get(key),
  };
  worker = createImageWorker({ ...services, storage: flaky }, services.redis, services.prefix);

  const startedAt = Date.now();
  await enqueueJob(services.db, services.queue, job);
  expect(await services.waitFor(job.id, isFinished)).toMatchObject({
    status: "completed",
    attempts: 2,
    errorCode: null,
  });
  expect(Date.now() - startedAt).toBeGreaterThanOrEqual(1_900);
});

test("a lasting problem fails the job after the last attempt", async () => {
  const { id } = await services.submitJob(await makeTestImage(50, 50));
  const storage = { ...services.storage, get: () => Promise.reject(new Error("secret address")) };
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    await processJob({ ...services, storage }, { jobId: id, attempt });
  }
  expect(await services.getBalance()).toBe(100); // Charged once, refunded once.
  const job = await services.getJob(id);
  expect(job).toMatchObject({ status: "failed", attempts: 3, errorCode: "internal_error" });
  expect(job.errorMessage).not.toContain("secret");
});

test("a damaged image is not retried", async () => {
  const image = await makeTestImage(400, 400);
  const { id } = await services.submitJob(image.subarray(0, image.length / 2));
  await processJob(services, { jobId: id, attempt: 1 });
  expect(await services.getJob(id)).toMatchObject({
    status: "failed",
    attempts: 1,
    errorCode: "corrupt_image",
  });
});

test("an image that always crashes its worker is given up on", async () => {
  const { id } = await services.submitJob(await makeTestImage(50, 50));
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    expect(await claimAttempt(services.db, { jobId: id, attempt })).not.toBeNull();
    await recoverJobs(services, afterLease()); // The worker died without a word.
  }
  expect(await services.getJob(id)).toMatchObject({ status: "failed", attempts: MAX_ATTEMPTS });
  expect(await recoverJobs(services, afterLease())).toMatchObject({ released: 0, requeued: 0 });
});

test("a slow worker cannot overwrite the attempt that replaced it", async () => {
  const { id } = await services.submitJob(await makeTestImage(50, 50));
  const reachedStorage = Promise.withResolvers<void>();
  const storageReply = Promise.withResolvers<Buffer>();
  const slowStorage = {
    ...services.storage,
    get: () => {
      reachedStorage.resolve();
      return storageReply.promise;
    },
  };
  const slow = processJob({ ...services, storage: slowStorage }, { jobId: id, attempt: 1 });
  await reachedStorage.promise;

  await recoverJobs(services, afterLease());
  await processJob(services, { jobId: id, attempt: 2 });
  const finished = await services.getJob(id);
  expect(finished).toMatchObject({ status: "completed", attempts: 2 });

  storageReply.reject(new Error("too late"));
  await slow;
  expect(await services.getJob(id)).toEqual(finished);
});

test("the same attempt delivered many times runs once", async () => {
  const { id } = await services.submitJob(await makeTestImage(50, 50));
  const claims = await Promise.all(
    Array.from({ length: 10 }, () => claimAttempt(services.db, { jobId: id, attempt: 1 })),
  );
  expect(claims.filter(Boolean)).toHaveLength(1);
});

test("recovery leaves healthy jobs alone, even when several workers run it", async () => {
  const image = await makeTestImage(50, 50);
  const waiting = await services.submitJob(image);
  await enqueueJob(services.db, services.queue, waiting);
  const running = await services.submitJob(image);
  await claimAttempt(services.db, { jobId: running.id, attempt: 1 });

  await Promise.all([1, 2, 3].map(() => recoverJobs(services)));
  expect((await services.getJob(running.id)).status).toBe("processing");

  // Even when it looks overdue, a waiting job is only ever in the queue once.
  await Promise.all([1, 2, 3].map(() => recoverJobs(services, new Date(Date.now() + 61_000))));
  expect(await services.queue.getWaitingCount()).toBe(1);
});

test("several workers giving up on the same job refund it once", async () => {
  const { id } = await services.submitJob(await makeTestImage(50, 50));
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    await claimAttempt(services.db, { jobId: id, attempt });
    if (attempt < MAX_ATTEMPTS) await recoverJobs(services, afterLease());
  }
  expect(await services.getBalance()).toBe(99);
  await Promise.all([1, 2, 3, 4, 5].map(() => recoverJobs(services, afterLease())));
  expect((await services.getJob(id)).status).toBe("failed");
  expect(await services.getBalance()).toBe(100);
});

test("a failed refund leaves the job unfinished instead of losing the credit", async () => {
  const { id } = await services.submitJob(await makeTestImage(50, 50));
  await claimAttempt(services.db, { jobId: id, attempt: 1 });
  await services.db.execute(sql`alter table credit_entries add constraint broken
    check (reason <> 'refund')`);
  const giveUp = () =>
    failAttempt(services.db, { jobId: id, attempt: 1 }, { code: "test", message: "test" });

  await expect(giveUp()).rejects.toThrow();
  expect((await services.getJob(id)).status).toBe("processing");

  await services.db.execute(sql`alter table credit_entries drop constraint broken`);
  expect(await giveUp()).toBe(true);
  expect(await services.getBalance()).toBe(100);
});
