import { loadEnv } from "@image-api/shared";
import { z } from "zod";
import { createDatabase } from "./client.ts";
import { getAccount, grantCredits } from "./credits.ts";
import { seedTestAccount, TEST_ACCOUNT_ID } from "./test-account.ts";

// Usage: seed-cli.ts [credits to add]
const extra = z.coerce.number().int().min(0).default(0).parse(process.argv[2]);
const env = loadEnv(z.object({ DATABASE_URL: z.url() }));

const { db, pool } = createDatabase(env.DATABASE_URL);
try {
  await seedTestAccount(db);
  if (extra > 0) await db.transaction((tx) => grantCredits(tx, TEST_ACCOUNT_ID, extra));
  const { balance } = await getAccount(db, TEST_ACCOUNT_ID);
  console.log(`Test account has ${balance} credits`);
} finally {
  await pool.end();
}
