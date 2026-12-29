import { loadEnv } from "@image-api/shared";
import { z } from "zod";
import { createApiKey, listApiKeys, revokeApiKey } from "./api-keys.ts";
import { createDatabase } from "./client.ts";
import { seedTestAccount, TEST_ACCOUNT_ID } from "./test-account.ts";

// Creates an API key for the local test account, for trying the API without signing in.
// It replaces the previous one, so this never reaches the limit.
const env = loadEnv(z.object({ DATABASE_URL: z.url() }));

const { db, pool } = createDatabase(env.DATABASE_URL);
try {
  await seedTestAccount(db);
  for (const { id } of await listApiKeys(db, TEST_ACCOUNT_ID)) {
    await revokeApiKey(db, TEST_ACCOUNT_ID, id);
  }
  const { key } = await createApiKey(db, TEST_ACCOUNT_ID, "Local key");
  console.log(key);
} finally {
  await pool.end();
}
