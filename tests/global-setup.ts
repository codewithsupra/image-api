import { runMigrations } from "@image-api/db";
import pg from "pg";

/** Gives every test run a fresh, fully migrated database. */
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
    const database = admin.escapeIdentifier(name);
    await admin.query(`drop database if exists ${database} with (force)`);
    await admin.query(`create database ${database}`);
  } finally {
    await admin.end();
  }

  await runMigrations(TEST_DATABASE_URL);
}
