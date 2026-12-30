import type { MetadataRoute } from "next";
import { SITE_URL } from "../src/links.ts";

export default function sitemap(): MetadataRoute.Sitemap {
  return ["/", "/docs", "/status"].map((path) => ({ url: new URL(path, SITE_URL).href }));
}
