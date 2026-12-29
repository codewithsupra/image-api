import { loadEnv, type HealthResponse } from "@image-api/shared";
import { connection } from "next/server";
import { z } from "zod";

async function getHealth(): Promise<HealthResponse | null> {
  const { API_URL } = loadEnv(z.object({ API_URL: z.url() }));
  try {
    const response = await fetch(new URL("/health", API_URL), {
      cache: "no-store",
      signal: AbortSignal.timeout(5_000),
    });
    return (await response.json()) as HealthResponse;
  } catch {
    return null;
  }
}

export default async function HomePage() {
  await connection(); // Check on every request, not at build time.
  const health = await getHealth();

  const rows = [
    ["API", health ? "up" : "down"],
    ["Postgres", health?.services.postgres ?? "unknown"],
    ["Redis", health?.services.redis ?? "unknown"],
  ] as const;

  return (
    <main className="mx-auto max-w-md px-6 py-24">
      <h1 className="text-2xl font-semibold">Image API</h1>
      <dl className="mt-8 divide-y divide-neutral-200 border-y border-neutral-200">
        {rows.map(([name, status]) => (
          <div key={name} className="flex justify-between py-3">
            <dt>{name}</dt>
            <dd className={status === "up" ? "text-green-700" : "text-red-700"}>{status}</dd>
          </div>
        ))}
      </dl>
    </main>
  );
}
