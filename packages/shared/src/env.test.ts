import { expect, test } from "vitest";
import { z } from "zod";
import { loadEnv } from "./env.ts";

const schema = z.object({
  DATABASE_URL: z.url(),
  PORT: z.coerce.number().default(4000),
});

test("returns parsed values and defaults", () => {
  expect(loadEnv(schema, { DATABASE_URL: "postgres://localhost/app" })).toEqual({
    DATABASE_URL: "postgres://localhost/app",
    PORT: 4000,
  });
});

test("names the missing setting", () => {
  expect(() => loadEnv(schema, {})).toThrow(/DATABASE_URL/);
});
