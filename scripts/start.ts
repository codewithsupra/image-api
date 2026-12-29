import { spawn } from "node:child_process";
import { loadEnv } from "@image-api/shared";
import { z } from "zod";
import { runMigrations } from "../packages/db/src/migrate.ts";

/**
 * Runs everything on one small server: updates the database, starts the API
 * in this process, then starts the worker in a second one. They share nothing
 * but the database and queue, so they can move to separate servers without
 * code changes. If either stops, both stop and the host restarts them.
 *
 * Runs from the bundle: see scripts/bundle.ts.
 */
const { DATABASE_URL } = loadEnv(z.object({ DATABASE_URL: z.url() }));
await runMigrations(DATABASE_URL, `${import.meta.dirname}/migrations`);

// The API goes first, so visitors aren't kept waiting while the worker loads.
// It handles SIGTERM itself.
await import("../apps/api/src/index.ts");

const worker = spawn(process.execPath, [`${import.meta.dirname}/worker.js`], { stdio: "inherit" });
let isStopping = false;
process.once("SIGTERM", () => {
  isStopping = true;
  worker.kill("SIGTERM");
});
worker.once("exit", (code, signal) => {
  if (isStopping) return;
  console.error(`The worker stopped unexpectedly (${signal ?? code})`);
  process.exitCode = 1;
  process.kill(process.pid, "SIGTERM");
});
