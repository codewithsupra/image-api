import { runMigrations } from "@image-api/db";
import pg from "pg";

/**
 * Builds a fresh, migrated template database. Each test file then copies it, so
 * files can run at the same time without seeing each other's jobs.
 */
export default async function setup() {
  const { TEST_DATABASE_URL, TEST_REDIS_URL } = process.env;
  if (!TEST_DATABASE_URL || !TEST_REDIS_URL) {
    throw new Error("Set TEST_DATABASE_URL and TEST_REDIS_URL (copy .env.example to .env)");
  }

  const url = new URL(TEST_DATABASE_URL);
  const name = url.pathname.slice(1);
  if (!name.endsWith("_test")) {
    throw new Error(`Refusing to run tests against "${name}": its name must end in _test`);
  }

  url.pathname = "/postgres";
  const admin = new pg.Client({ connectionString: url.toString() });
  await admin.connect();
  try {
    // Includes copies left behind by a test run that was interrupted.
    const { rows } = await admin.query<{ datname: string }>(
      "select datname from pg_database where datname = $1 or starts_with(datname, $1 || '_copy_')",
      [name],
    );
    for (const { datname } of rows) {
      await admin.query(`drop database ${admin.escapeIdentifier(datname)} with (force)`);
    }
    await admin.query(`create database ${admin.escapeIdentifier(name)}`);
  } finally {
    await admin.end();
  }

  await runMigrations(TEST_DATABASE_URL);
}
