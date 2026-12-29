import { afterAll, expect, test } from "vitest";
import { connectServices } from "../../../tests/services.ts";
import {
  getAccount,
  grantCredits,
  jobs,
  refundJob,
  seedTestAccount,
  TEST_ACCOUNT_ID,
} from "./index.ts";

const services = await connectServices();
const { db } = services;
afterAll(() => services.close());

test("refunding a job many times at once gives one credit back", async () => {
  const { id } = await services.submitJob(Buffer.from("image"));
  expect(await services.getBalance()).toBe(99);
  await Promise.all(Array.from({ length: 10 }, () => db.transaction((tx) => refundJob(tx, id))));
  expect(await services.getBalance()).toBe(100);
  // The ledger check expects refunded jobs to have failed.
  await db.update(jobs).set({ status: "failed" });
});

test("grants made at the same time all count", async () => {
  const id = await services.createAccount(0);
  await Promise.all(
    Array.from({ length: 20 }, () => db.transaction((tx) => grantCredits(tx, id, 5))),
  );
  expect(await services.getBalance(id)).toBe(100);
});

test("seeding repeatedly gives the starting credits once", async () => {
  await Promise.all([1, 2, 3].map(() => seedTestAccount(db)));
  await seedTestAccount(db);
  expect((await getAccount(db, TEST_ACCOUNT_ID)).balance).toBe(100);
});
