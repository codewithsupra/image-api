import { eq } from "drizzle-orm";
import type { Database } from "./client.ts";
import { renewFreeCredits } from "./plans.ts";
import { accounts } from "./schema.ts";

/** Finds the person's account, or creates it on the Free plan. Returns its ID. */
export function signInWithGitHub(
  db: Database,
  { id: githubId, login: name }: { id: number; login: string },
): Promise<string> {
  return db.transaction(async (tx) => {
    // If two first sign-ins arrive together, the unique ID lets only one create the account.
    const [created] = await tx
      .insert(accounts)
      .values({ githubId, name, plan: "free" })
      .onConflictDoNothing({ target: accounts.githubId })
      .returning({ id: accounts.id });
    if (created) {
      await renewFreeCredits(tx, created.id);
      return created.id;
    }
    const [existing] = await tx
      .update(accounts)
      .set({ name })
      .where(eq(accounts.githubId, githubId))
      .returning({ id: accounts.id });
    return existing!.id;
  });
}
