import { loadEnv } from "@image-api/shared";
import type { Metadata } from "next";
import { z } from "zod";
import { Guide } from "../../src/guide/guide.tsx";

export const metadata: Metadata = {
  title: "API guide: Image API",
  description:
    "Convert your first image from your own code, and see every option, limit and error.",
};

export default function GuidePage() {
  const { API_URL } = loadEnv(z.object({ API_URL: z.url() }));
  return <Guide apiUrl={API_URL.replace(/\/$/, "")} />;
}
