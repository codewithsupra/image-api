import { runMigrations } from "@image-api/db";
import pg from "pg";

/** Creates the test database if needed and brings it up to date. */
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
    const { rowCount } = await admin.query("select 1 from pg_database where datname = $1", [name]);
    if (!rowCount) await admin.query(`create database ${admin.escapeIdentifier(name)}`);
  } finally {
    await admin.end();
  }

  await runMigrations(TEST_DATABASE_URL);
}
