import { loadEnv } from "@image-api/shared";
import { z } from "zod";
import { Playground } from "../src/playground/playground.tsx";

export default function HomePage() {
  // Read on the server, so a missing setting fails the build with a clear message.
  const { API_URL } = loadEnv(z.object({ API_URL: z.url() }));
  return <Playground apiUrl={API_URL.replace(/\/$/, "")} />;
}
