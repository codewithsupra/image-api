import { existsSync } from "node:fs";
import type { NextConfig } from "next";

// All apps share the .env file at the repo root.
const envFile = "../../.env";
if (existsSync(envFile)) process.loadEnvFile(envFile);

const apiUrl = process.env.API_URL?.replace(/\/$/, "");

const config: NextConfig = {
  transpilePackages: ["@image-api/shared"],
  // Sign-in and the dashboard reach the API through the website, so their cookies
  // belong to this address. Browsers block cookies from another one.
  rewrites: async () =>
    ["auth", "billing", "dashboard"].flatMap((area) => [
      { source: `/api/${area}`, destination: `${apiUrl}/${area}` },
      { source: `/api/${area}/:path*`, destination: `${apiUrl}/${area}/:path*` },
    ]),
};

export default config;
