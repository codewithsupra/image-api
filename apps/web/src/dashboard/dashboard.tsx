"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { CurlCommand } from "../curl-command.tsx";
import { GITHUB_URL } from "../links.ts";
import { Alert } from "../playground/arrival.tsx";
import { signOut, type Account, type AccountJob } from "./api.ts";
import { firstCommand } from "./command.ts";
import { ImageList } from "./image-list.tsx";
import { Keys, type NewKey } from "./keys.tsx";
import { describeRenewal, PlanSection, showCredits } from "./plan.tsx";
import { useAccount } from "./use-account.ts";

/** Download links last 15 minutes. */
const LINK_FRESH_MS = 10 * 60_000;
const WAKING_AFTER_MS = 1_500;

export function Dashboard({ apiUrl }: { apiUrl: string }) {
  const { view, refresh, retry, onError, markSignedOut } = useAccount(apiUrl);
  const [newKey, setNewKey] = useState<NewKey | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  if (view.state !== "ready") {
    return (
      <Shell>
        <div className="grid flex-1 side:grid-cols-[minmax(0,1fr)_var(--column)]">
          {/* The first thing on the left is the same picture the playground opens with. */}
          <div className="hidden items-center justify-center px-6 pb-6 side:flex">
            <img src="/samples/great-wave-preview.webp" alt="" className="max-h-full w-full" />
          </div>
          <div className="px-4 pt-6 pb-8 mid:px-6 side:pt-3">
            {view.state === "loading" && <Loading />}
            {view.state === "signed-out" && <SignIn />}
            {view.state === "failed" && (
              <>
                <h1 className="mb-4 text-4xl leading-[1.06] font-semibold tracking-[-0.025em]">
                  Your dashboard didn’t load
                </h1>
                <Alert message={view.message} />
                <button
                  type="button"
                  onClick={retry}
                  className="mt-5 h-11.5 w-full cursor-pointer bg-red font-semibold text-white hover:bg-red-deep"
                >
                  Try again
                </button>
              </>
            )}
          </div>
        </div>
      </Shell>
    );
  }

  const { account, loadedAt } = view;

  async function download(job: AccountJob) {
    let current = job;
    if (Date.now() - loadedAt > LINK_FRESH_MS) {
      const latest = await refresh();
      current = latest?.jobs.find(({ id }) => id === job.id) ?? job;
    }
    if (current.output?.url) window.location.assign(current.output.url);
  }

  async function leave() {
    setProblem(null);
    try {
      await signOut();
      setNewKey(null);
      markSignedOut();
    } catch (error) {
      setProblem(onError(error));
    }
  }

  return (
    <Shell account={account} onSignOut={leave}>
      <h1 className="sr-only">Dashboard</h1>
      <div className="flex flex-1 flex-col gap-8 px-4 pt-2 pb-6 mid:px-6 side:grid side:grid-cols-[minmax(0,1fr)_var(--column)] side:gap-0 side:px-0 side:pt-3">
        <div className="flex flex-col gap-8 side:order-2 side:px-6">
          {problem && <Alert message={problem} />}
          <section aria-label="Credits">
            <p className="text-(length:--figure) leading-[0.83] font-semibold tracking-[-0.045em]">
              {showCredits(account.credits)}
            </p>
            <p className="mt-3.5 text-lg leading-6">
              {account.credits === 1 ? "credit" : "credits"} left. Each image costs one.
            </p>
            {account.plan && (
              <p className="text-[17px] leading-6">{describeRenewal(account.plan)}</p>
            )}
          </section>
          <Keys
            keys={account.keys}
            newKey={newKey}
            onNewKey={setNewKey}
            onChange={refresh}
            onError={onError}
          />
          {account.plan && <PlanSection plan={account.plan} onError={onError} />}
        </div>
        <section aria-labelledby="images-title" className="min-w-0 side:order-1 side:pl-6">
          <h2 id="images-title" className="mb-3 text-[22px] leading-7 font-semibold">
            {account.jobs.length ? "Recent images" : "Convert your first image"}
          </h2>
          {account.jobs.length ? (
            <>
              <ImageList jobs={account.jobs} onDownload={download} />
              <p className="mt-3 text-[15px] leading-5 text-soft">
                Drawn to scale: the outline is the original’s file size, the solid part is the
                result’s.
              </p>
            </>
          ) : (
            <FirstImage hasKey={account.keys.length > 0} hasNewKey={newKey !== null} />
          )}
        </section>
      </div>
      <div className="side:sticky side:bottom-0">
        <CurlCommand command={firstCommand(apiUrl, newKey?.key)} />
      </div>
    </Shell>
  );
}

interface ShellProps {
  account?: Account;
  onSignOut?: () => void;
  children: React.ReactNode;
}

function Shell({ account, onSignOut, children }: ShellProps) {
  const link = "py-2.5 underline hover:decoration-2";
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex min-h-13 flex-wrap items-center justify-between gap-x-5 px-4 text-[17px] mid:min-h-15 mid:px-6 side:px-6 side:pt-1">
        <Link href="/" className="py-2.5 font-bold hover:underline">
          Image API
        </Link>
        <nav className="flex min-w-0 items-center gap-x-5">
          <Link href="/" className={link}>
            Playground
          </Link>
          <a href={GITHUB_URL} className={`${link} hidden mid:block side:block`}>
            Code on GitHub
          </a>
          {account && (
            <>
              <span className="hidden truncate mid:block side:block">{account.name}</span>
              <button type="button" onClick={onSignOut} className={`${link} cursor-pointer`}>
                Sign out
              </button>
            </>
          )}
        </nav>
      </header>
      <main className="flex flex-1 flex-col">{children}</main>
    </div>
  );
}

function Loading() {
  const [isSlow, setIsSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setIsSlow(true), WAKING_AFTER_MS);
    return () => clearTimeout(timer);
  }, []);
  return (
    <div role="status">
      <p className="text-[22px] leading-7 font-semibold">
        {isSlow ? "Waking up the server" : "Loading"}
      </p>
      {isSlow && (
        <p className="mt-1.5 text-[17px] leading-[23px]">
          This takes about a minute on free hosting. The page continues by itself.
        </p>
      )}
    </div>
  );
}

const SIGN_IN_PROBLEMS: Record<string, string> = {
  failed: "You are not signed in yet. GitHub didn’t confirm it, so try again.",
  unavailable: "Signing in is not set up on this server yet.",
};

function SignIn() {
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    // Known only in the browser, because the page itself is the same for everyone.
    const reason = new URLSearchParams(window.location.search).get("sign-in");
    const timer = setTimeout(() => setProblem(SIGN_IN_PROBLEMS[reason ?? ""] ?? null));
    return () => clearTimeout(timer);
  }, []);
  return (
    <>
      <h1 className="text-4xl leading-[1.06] font-semibold tracking-[-0.025em] text-balance side:text-[46px]">
        Use it from your own code
      </h1>
      <p className="mt-3 text-[17px] leading-[23px] side:mt-4.5 side:text-lg side:leading-[25px]">
        Sign in to get an API key and 100 free credits a month. Each image costs one credit.
      </p>
      {problem && (
        <div className="mt-4">
          <Alert message={problem} />
        </div>
      )}
      {/* A plain link: the API answers with a redirect to GitHub. */}
      <a
        href="/api/auth/github"
        className="mt-6 flex h-11.5 items-center justify-center bg-red text-[17px] font-semibold text-white hover:bg-red-deep"
      >
        Sign in with GitHub
      </a>
      <p className="mt-3 text-[15px] leading-5 text-soft">
        We keep your GitHub ID and username, nothing else. We can’t see your email or your code.
      </p>
    </>
  );
}

function FirstImage({ hasKey, hasNewKey }: { hasKey: boolean; hasNewKey: boolean }) {
  return (
    <div className="border-3 border-dashed border-ink bg-white p-5 text-lg leading-[25px] side:p-8">
      <ol className="flex list-decimal flex-col gap-2 pl-6">
        <li className={hasKey ? "text-soft" : "font-semibold"}>
          Create an API key.{hasKey && " Done ✓"}
        </li>
        <li className={hasKey ? "font-semibold" : ""}>
          Copy the command at the bottom of this page and run it in a terminal.
          {hasNewKey && " Your new key is already in it."}
          {hasKey && !hasNewKey && " Put your key in it first."}
        </li>
        <li>Watch your image appear here.</li>
      </ol>
      <p className="mt-4 text-[15px] leading-5 text-soft">
        The command converts The Great Wave, so you don’t need a picture of your own.
      </p>
    </div>
  );
}
