import "./globals.css";
import type { Metadata } from "next";
import { Baloo_2, Hind } from "next/font/google";
import type { ReactNode } from "react";

const heading = Baloo_2({ subsets: ["latin", "devanagari"], weight: ["700", "800"], variable: "--font-heading" });
const body = Hind({ subsets: ["latin", "devanagari"], weight: ["400", "500", "600", "700"], variable: "--font-body" });

export const metadata: Metadata = {
  title: "Twiggy Genie",
  description: "Tell Genie what you feel like eating. It checks your diet and allergies, and orders only after you say yes.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang="en" className={`${heading.variable} ${body.variable}`}><body>{children}</body></html>;
}
