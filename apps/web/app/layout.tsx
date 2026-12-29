import type { Metadata, Viewport } from "next";
import { Familjen_Grotesk } from "next/font/google";
import type { ReactNode } from "react";
import "./globals.css";

const familjen = Familjen_Grotesk({ subsets: ["latin"], variable: "--font-familjen" });

export const metadata: Metadata = {
  title: "Image API: resize, compress and convert images",
  description:
    "Try an image processing API in your browser. Drop in an image, watch it being processed, and compare the result.",
};

export const viewport: Viewport = { themeColor: "#ffffff" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={familjen.variable}>
      <body className="bg-white font-sans text-ink antialiased">{children}</body>
    </html>
  );
}
