import { eq } from "drizzle-orm";
import type { Database } from "./client.ts";
import { grantCredits } from "./credits.ts";
import { accounts } from "./schema.ts";

export const SIGN_UP_CREDITS = 100;

/** Finds the person's account, or creates it with its starting credits. Returns its ID. */
export function signInWithGitHub(
  db: Database,
  { id: githubId, login: name }: { id: number; login: string },
): Promise<string> {
  return db.transaction(async (tx) => {
    // If two first sign-ins arrive together, the unique ID lets only one create the account.
    const [created] = await tx
      .insert(accounts)
      .values({ githubId, name })
      .onConflictDoNothing({ target: accounts.githubId })
      .returning({ id: accounts.id });
    if (created) {
      await grantCredits(tx, created.id, SIGN_UP_CREDITS);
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
