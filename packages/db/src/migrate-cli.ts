import { loadEnv } from "@image-api/shared";
import { z } from "zod";
import { runMigrations } from "./migrate.ts";

const env = loadEnv(z.object({ DATABASE_URL: z.url() }));
await runMigrations(env.DATABASE_URL);
console.log("Database is up to date");
