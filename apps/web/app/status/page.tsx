import { loadEnv } from "@image-api/shared";
import type { Metadata } from "next";
import { z } from "zod";
import { Status } from "../../src/status/status.tsx";

export const metadata: Metadata = {
  title: "Status: Image API",
  description: "How many images are waiting, and how long each one takes.",
};

export default function StatusPage() {
  const { API_URL } = loadEnv(z.object({ API_URL: z.url() }));
  return <Status apiUrl={API_URL.replace(/\/$/, "")} />;
}
