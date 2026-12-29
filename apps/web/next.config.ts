import { existsSync } from "node:fs";
import type { NextConfig } from "next";

// All apps share the .env file at the repo root.
const envFile = "../../.env";
if (existsSync(envFile)) process.loadEnvFile(envFile);

const config: NextConfig = {
  transpilePackages: ["@image-api/shared"],
};

export default config;
