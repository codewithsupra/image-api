import { globSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { JOB_ERRORS, REQUEST_ERRORS } from "../apps/web/src/guide/errors.ts";

// The website's own endpoints have errors that people with an API key never see.
const SOURCES = [
  "apps/api/src/{app,errors,rate-limit}.ts",
  "apps/api/src/auth/api-key.ts",
  "apps/api/src/{jobs,remote}/*.ts",
  "apps/worker/src/process-job.ts",
  "packages/images/src/*.ts",
];

it("explains every error the API can give", () => {
  const code = globSync(SOURCES, { exclude: ["**/*.test.ts"] })
    .map((file) => readFileSync(file, "utf8"))
    .join("\n");
  const used = [
    ...code.matchAll(/new (?:ApiError|ImageError)\(\s*(?:\d+,\s*)?"([a-z_]+)"/g),
    ...code.matchAll(/body\("([a-z_]+)"/g),
    ...code.matchAll(/code: "([a-z_]+)"/g),
  ].map((match) => match[1]);
  const explained = [...REQUEST_ERRORS, ...JOB_ERRORS].map((error) => error.code);
  expect(new Set(used).size).toBeGreaterThan(15);
  expect([...new Set(used)].sort()).toEqual([...new Set(explained)].sort());
});
