"use client";

import { useEffect, useState } from "react";
import { Alert } from "../playground/arrival.tsx";
import { openPlanPage, type Plan } from "./api.ts";

const PRO_PRICE = "$19";
const PRO_CREDITS = 10_000;

const showDate = (date: string) =>
  new Date(date).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });

export const showCredits = (credits: number) => credits.toLocaleString("en");

/** When the credits change next, in one sentence. */
export function describeRenewal({ name, monthlyCredits, renewsAt, isEnding }: Plan): string {
  if (!renewsAt) return "";
  if (isEnding) return `Pro ends on ${showDate(renewsAt)}. After that you are on the Free plan.`;
  const label = name === "pro" ? "Pro" : "Free";
  return `${label} plan: back to ${showCredits(monthlyCredits)} on ${showDate(renewsAt)}.`;
}

interface PlanSectionProps {
  plan: Plan;
  onError: (error: unknown) => string | null;
}

/** Upgrading and managing both happen on Stripe's own pages. */
export function PlanSection({ plan, onError }: PlanSectionProps) {
  const [isLeaving, setIsLeaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Going back from Stripe can show this page exactly as it was left.
  useEffect(() => {
    const onShow = (event: PageTransitionEvent) => {
      if (event.persisted) setIsLeaving(false);
    };
    window.addEventListener("pageshow", onShow);
    return () => window.removeEventListener("pageshow", onShow);
  }, []);

  async function leaveFor(page: "checkout" | "portal") {
    setIsLeaving(true);
    setError(null);
    try {
      const { url } = await openPlanPage(page);
      window.location.assign(url);
    } catch (problem) {
      setError(onError(problem));
      setIsLeaving(false);
    }
  }

  const isPro = plan.name === "pro";
  if (!isPro && !plan.canUpgrade) return null;
  const button =
    "mt-3 h-11.5 w-full cursor-pointer border-2 border-ink px-4 font-semibold hover:bg-white disabled:cursor-default";

  return (
    <section aria-labelledby="plan-title">
      <h2 id="plan-title" className="text-[22px] leading-7 font-semibold">
        {isPro ? "Your Pro plan" : "Need more credits?"}
      </h2>
      {isPro ? (
        <>
          <p className="mt-1 text-[17px] leading-[23px]">
            {plan.isEnding
              ? "You cancelled it. You can still change your mind."
              : `${PRO_PRICE} a month. See your invoices or cancel at any time.`}
          </p>
          <button
            type="button"
            disabled={isLeaving}
            onClick={() => leaveFor("portal")}
            className={button}
          >
            {isLeaving ? "Opening Stripe" : "Manage plan"}
          </button>
        </>
      ) : (
        <>
          <p className="mt-1 text-[17px] leading-[23px]">
            Pro gives you {showCredits(PRO_CREDITS)} a month for {PRO_PRICE}.
          </p>
          <button
            type="button"
            disabled={isLeaving}
            onClick={() => leaveFor("checkout")}
            className={button}
          >
            {isLeaving ? "Opening Stripe" : "Upgrade to Pro"}
          </button>
          <p className="mt-3 text-[15px] leading-5">
            <strong>This is a demo, so no real money is taken.</strong> Pay with the test card{" "}
            <span className="font-mono text-[14px] whitespace-nowrap select-all">
              4242 4242 4242 4242
            </span>
            , any future date and any CVC.
          </p>
        </>
      )}
      {error && (
        <div className="mt-3">
          <Alert message={error} />
        </div>
      )}
    </section>
  );
}
