import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { get } from "node:http";
import { text } from "node:stream/consumers";
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";
import { accounts, createApiKey, createDatabase, grantCredits } from "@image-api/db";
import pg from "pg";

/**
 * Measures how much one small server can handle. Runs the real server image in
 * Docker with the free plan's 512 MB, sends it images, then checks that nothing
 * was lost. Everything it touches is its own: database, queue and files.
 *
 *   pnpm load-test
 */
const { values: args } = parseArgs({
  options: {
    memory: { type: "string", default: "512m" },
    cpus: { type: "string", default: "1" },
    steady: { type: "string", default: "40" }, // Images sent one by one, at an even pace.
    burst: { type: "string", default: "120" }, // Images sent as fast as the server takes them.
    env: { type: "string", multiple: true, default: [] }, // Extra settings: NAME=value
    json: { type: "boolean", default: false },
    "skip-build": { type: "boolean", default: false },
  },
});

const NAME = "image-api-load";
const DATABASE = "image_api_load";
const REDIS_DB = "2";
const ADMIN_URL = "postgres://postgres:postgres@localhost:5432/postgres";
const DATABASE_URL = `postgres://postgres:postgres@localhost:5432/${DATABASE}`;
const API = "http://127.0.0.1:4100";
const STEADY_EVERY_MS = 500;
const SENDERS = 10;
const IMAGES_PER_ACCOUNT = 40; // Below the limit of 60 a minute.

/** The same work in the same order every time, so runs can be compared. */
const WORK = [
  ["great-wave.png", { width: "1200", format: "webp" }],
  ["wheat-field.jpg", { width: "1200", format: "webp" }],
  ["space-station.jpg", { width: "800", format: "jpeg" }],
  ["wheat-field.jpg", { width: "800", format: "avif" }],
  ["great-wave.png", { width: "400", format: "png" }],
  ["space-station.jpg", { width: "1600", format: "webp" }],
] as const;
const files = new Map(
  WORK.map(([file]) => [file, readFileSync(`apps/web/public/samples/${file}`)] as const),
);

const note = (text: string) => console.error(text);
const docker = (...command: string[]) =>
  execFileSync("docker", command, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const inService = (service: string, ...command: string[]) =>
  docker("compose", "exec", "-T", service, ...command);

async function admin(...statements: string[]) {
  const client = new pg.Client({ connectionString: ADMIN_URL });
  await client.connect();
  try {
    for (const statement of statements) await client.query(statement);
  } finally {
    await client.end();
  }
}

async function cleanUp() {
  spawnSync("docker", ["rm", "-f", NAME], { stdio: "ignore" });
  await admin(`drop database if exists ${DATABASE} with (force)`);
  inService("redis", "redis-cli", "-n", REDIS_DB, "flushdb");
  inService("storage", "rm", "-rf", `/data/${NAME}`);
}

async function startServer() {
  await admin(`create database ${DATABASE}`);
  inService("storage", "mkdir", "-p", `/data/${NAME}`);
  const network = Object.keys(
    JSON.parse(
      docker(
        "inspect",
        "-f",
        "{{json .NetworkSettings.Networks}}",
        docker("compose", "ps", "-q", "postgres"),
      ),
    ) as object,
  )[0]!;
  const env = {
    DATABASE_URL: `postgres://postgres:postgres@postgres:5432/${DATABASE}`,
    REDIS_URL: `redis://redis:6379/${REDIS_DB}`,
    S3_ENDPOINT: "http://storage:7070",
    S3_REGION: "auto",
    S3_BUCKET: NAME,
    S3_ACCESS_KEY_ID: "local-access-key",
    S3_SECRET_ACCESS_KEY: "local-secret-key",
    WEB_ORIGIN: "http://localhost:3000",
    LOG_LEVEL: "warn",
  };
  const settings = [...Object.entries(env).map(([k, v]) => `${k}=${v}`), ...args.env];
  docker(
    ...["run", "-d", "--name", NAME, "--network", network, "-p", "127.0.0.1:4100:4000"],
    ...["--memory", args.memory, "--memory-swap", args.memory, "--cpus", args.cpus],
    ...settings.flatMap((setting) => ["-e", setting]),
    NAME,
  );
  const startedAt = performance.now();
  for (let tries = 0; tries < 300; tries++) {
    const response = await fetch(`${API}/health`).catch(() => null);
    if (response?.ok) return Math.round((performance.now() - startedAt) / 100) / 10;
    await sleep(300);
  }
  throw new Error(`The server did not start:\n${docker("logs", NAME)}`);
}

const socketPath = docker("context", "inspect", "-f", "{{.Endpoints.docker.Host}}").replace(
  "unix://",
  "",
);

/** What the container has used so far. Asked from outside, so it costs the server nothing. */
async function readUsage() {
  const stats = await new Promise<string>((resolve, reject) => {
    const path = `/containers/${NAME}/stats?stream=false&one-shot=true`;
    get({ socketPath, path }, async (response) => resolve(await text(response))).on(
      "error",
      reject,
    );
  });
  const { cpu_stats: cpu, memory_stats: memory } = JSON.parse(stats) as {
    cpu_stats: { cpu_usage: { total_usage: number } };
    memory_stats: { stats?: { anon: number } };
  };
  return {
    cpuMs: cpu.cpu_usage.total_usage / 1_000_000,
    // Memory the programs hold, without the file cache, which can be given up.
    memoryMb: (memory.stats?.anon ?? 0) / 1024 / 1024,
  };
}

const { db, pool } = createDatabase(DATABASE_URL);
let sent = 0;
let refused = 0;
let dropped = 0;
let keys: string[] = [];

async function send(phase: string) {
  const number = sent++;
  const [file, options] = WORK[number % WORK.length]!;
  const key = keys[Math.floor(number / IMAGES_PER_ACCOUNT)]!;
  for (let tries = 0; tries < 200; tries++) {
    const form = new FormData();
    for (const [name, value] of Object.entries(options)) form.append(name, value);
    form.append("file", new Blob([new Uint8Array(files.get(file)!)]), file);
    // The same key each time, so a retry can never create a second job.
    const response = await fetch(`${API}/v1/jobs`, {
      method: "POST",
      body: form,
      headers: { authorization: `Bearer ${key}`, "idempotency-key": `${phase}-${number}` },
    }).catch(() => null);
    if (response?.ok) {
      await response.arrayBuffer();
      return;
    }
    if (!response) dropped++;
    else if (response.status === 503) refused++;
    else throw new Error(`Unexpected answer ${response.status}: ${await response.text()}`);
    await sleep(250);
  }
  throw new Error("Gave up sending an image");
}

async function untilFinished() {
  for (let tries = 0; tries < 3_000; tries++) {
    const { rows } = await pool.query(
      "select count(*)::int as count from jobs where status in ('queued', 'processing')",
    );
    if (rows[0].count === 0) return;
    await sleep(100);
  }
  throw new Error("Images are still unfinished after five minutes");
}

async function measure(phase: string, run: () => Promise<void>) {
  const before = await readUsage();
  let peakMb = before.memoryMb;
  const watch = setInterval(() => {
    readUsage().then(
      ({ memoryMb }) => (peakMb = Math.max(peakMb, memoryMb)),
      () => {}, // The container is gone; the checks at the end report it.
    );
  }, 500);
  await run();
  await untilFinished();
  clearInterval(watch);
  const after = await readUsage();
  const { rows } = await pool.query(
    `with done as (
       select extract(epoch from started_at - created_at) * 1000 as waiting,
              extract(epoch from finished_at - started_at) * 1000 as converting,
              extract(epoch from finished_at - created_at) * 1000 as total,
              created_at, finished_at
       from jobs where idempotency_key like $1 || '-%' and status = 'completed')
     select count(*)::int as images,
       extract(epoch from max(finished_at) - min(created_at))::float as seconds,
       percentile_cont(array[0.5, 0.95]) within group (order by waiting) as waiting,
       percentile_cont(array[0.5, 0.95]) within group (order by converting) as converting,
       percentile_cont(array[0.5, 0.95]) within group (order by total) as total
     from done`,
    [phase],
  );
  const { images, seconds, waiting, converting, total } = rows[0];
  const round = (values: number[]) => values.map((value) => Math.round(value));
  return {
    images,
    perMinute: Math.round((images / seconds) * 60),
    waitingMs: round(waiting),
    convertingMs: round(converting),
    totalMs: round(total),
    peakMemoryMb: Math.round(Math.max(peakMb, after.memoryMb)),
    cpuPercent: Math.round((after.cpuMs - before.cpuMs) / seconds / 10),
  };
}

/** Everything accepted must be converted and paid for, exactly once. */
async function check() {
  const { rows } = await pool.query(`select
    (select count(*) from jobs)::int as jobs,
    (select count(*) from jobs where status = 'completed')::int as completed,
    (select count(*) from jobs where attempts > 1)::int as retried,
    (select count(*) from accounts a where balance <>
      (select coalesce(sum(amount), 0) from credit_entries where account_id = a.id))::int as unbalanced,
    (select coalesce(-sum(amount), 0) from credit_entries where job_id is not null)::int as paid`);
  // Any crash stops the container, because the API and the worker stop together.
  const isRunning = docker("inspect", "-f", "{{.State.Running}}", NAME) === "true";
  const result = { sent, ...rows[0], refused, dropped, isRunning };
  const isCorrect =
    result.jobs === sent &&
    result.completed === sent &&
    result.paid === sent &&
    result.unbalanced === 0 &&
    isRunning;
  return { ...result, isCorrect };
}

try {
  if (!args["skip-build"]) {
    note("Building the server image");
    docker("build", "-q", "-t", NAME, ".");
  }
  await cleanUp();
  note(`Starting it with ${args.memory} of memory and ${args.cpus} CPU`);
  const startSeconds = await startServer();

  const total = 1 + Number(args.steady) + Number(args.burst);
  keys = await Promise.all(
    Array.from({ length: Math.ceil(total / IMAGES_PER_ACCOUNT) }, async (_, i) => {
      const [account] = await db
        .insert(accounts)
        .values({ name: `Load ${i}` })
        .returning();
      await db.transaction((tx) => grantCredits(tx, account!.id, IMAGES_PER_ACCOUNT));
      return (await createApiKey(db, account!.id, "Load test")).key;
    }),
  );

  // The worker starts after the API, so wait until it has converted something.
  note("Warming up");
  await send("warm-up");
  await untilFinished();

  note(`Steady: ${args.steady} images, ${1_000 / STEADY_EVERY_MS} a second`);
  const steady = await measure("steady", async () => {
    const sending: Promise<void>[] = [];
    for (let i = 0; i < Number(args.steady); i++) {
      sending.push(send("steady"));
      await sleep(STEADY_EVERY_MS);
    }
    await Promise.all(sending);
  });

  note(`Burst: ${args.burst} images as fast as possible`);
  const burst = await measure("burst", async () => {
    let left = Number(args.burst);
    await Promise.all(
      Array.from({ length: SENDERS }, async () => {
        while (left-- > 0) await send("burst");
      }),
    );
  });
  const checks = { startSeconds, ...(await check()) };

  if (args.json) console.log(JSON.stringify({ steady, burst, checks }));
  else {
    const row = ({ waitingMs, convertingMs, totalMs, ...rest }: typeof steady) => ({
      ...rest,
      "waiting ms": waitingMs.join(" / "),
      "converting ms": convertingMs.join(" / "),
      "total ms": totalMs.join(" / "),
    });
    console.log("Times are typical / the time that 95 of 100 images beat.");
    console.table({ steady: row(steady), burst: row(burst) });
    console.log(checks);
  }
  if (!checks.isCorrect) process.exitCode = 1;
} finally {
  await pool.end().catch(() => {});
  await cleanUp();
}
