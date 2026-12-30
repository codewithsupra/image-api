import { Analytics } from "@vercel/analytics/next";
import type { Metadata, Viewport } from "next";
import { DM_Mono, Familjen_Grotesk } from "next/font/google";
import type { ReactNode } from "react";
import { SITE_URL } from "../src/links.ts";
import "./globals.css";

const familjen = Familjen_Grotesk({ subsets: ["latin"], variable: "--font-familjen" });
const dmMono = DM_Mono({ subsets: ["latin"], weight: "400", variable: "--font-dm-mono" });

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: "Image API: resize, compress and convert images",
  description:
    "The same picture in a smaller file, with one API call. Drop in an image, watch it being processed, and compare the result.",
  openGraph: { type: "website", siteName: "Image API" },
  twitter: { card: "summary_large_image" },
};

export const viewport: Viewport = { themeColor: "#e3e6e4" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${familjen.variable} ${dmMono.variable}`}>
      <body className="bg-mount font-sans text-ink antialiased">
        {children}
        {/* Counts visits without cookies. The script only exists on Vercel. */}
        {process.env.VERCEL && <Analytics />}
      </body>
    </html>
  );
}
