import type { Metadata } from "next";
import Home from "@/components/home";
import { DESCRIPTION, REPO, SITE } from "@/site";

export const metadata: Metadata = { alternates: { canonical: "/" } };

/** Tells search engines what this is. Only facts that are true of the site. */
const ABOUT = {
  "@context": "https://schema.org", "@type": "WebApplication", name: "Twiggy Genie", url: SITE, description: DESCRIPTION,
  applicationCategory: "FoodApplication", operatingSystem: "Any", inLanguage: ["en-IN", "hi-IN"], isAccessibleForFree: true,
  offers: { "@type": "Offer", price: 0, priceCurrency: "INR" }, sameAs: [REPO],
};

export default function Page() {
  return <>
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ABOUT) }} />
    <Home />
  </>;
}
