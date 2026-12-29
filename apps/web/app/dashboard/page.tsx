import { loadEnv } from "@image-api/shared";
import type { Metadata } from "next";
import { z } from "zod";
import { Dashboard } from "../../src/dashboard/dashboard.tsx";

export const metadata: Metadata = {
  title: "Dashboard: Image API",
  description: "Your credits, API keys and recent images.",
  robots: { index: false },
};

export default function DashboardPage() {
  const { API_URL } = loadEnv(z.object({ API_URL: z.url() }));
  return <Dashboard apiUrl={API_URL.replace(/\/$/, "")} />;
}
