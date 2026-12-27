import "./globals.css";
import type { Metadata, Viewport } from "next";
import { Baloo_2, Hind } from "next/font/google";
import type { ReactNode } from "react";
import { DESCRIPTION, SITE, TITLE } from "@/site";

// These subsets load early. Hindi letters and ₹ are still included, and load when a page first shows one.
const heading = Baloo_2({ subsets: ["latin"], weight: ["700", "800"], variable: "--font-heading" });
const body = Hind({ subsets: ["latin"], weight: ["400", "500", "600", "700"], variable: "--font-body" });

export const metadata: Metadata = {
  metadataBase: new URL(SITE),
  title: { default: TITLE, template: "%s | Twiggy Genie" },
  description: DESCRIPTION,
  applicationName: "Twiggy Genie",
  openGraph: { type: "website", siteName: "Twiggy Genie", locale: "en_IN", title: TITLE, description: DESCRIPTION, url: "/" },
  twitter: { card: "summary_large_image", title: TITLE, description: DESCRIPTION },
};
export const viewport: Viewport = { themeColor: "#ffc22e" };

/** Runs before the first paint. Someone who has chatted here before sees the logo, not a flash of the welcome page. */
const RETURNING = `try{for(var k in localStorage)if(k.indexOf("twiggy-chat-")===0)document.documentElement.classList.add("returning")}catch(e){}`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en-IN" className={`${heading.variable} ${body.variable}`} suppressHydrationWarning>
      <body><script dangerouslySetInnerHTML={{ __html: RETURNING }} />{children}</body>
    </html>
  );
}
