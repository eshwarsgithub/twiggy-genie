import type { Metadata } from "next";

const title = "12 attacks on a food-ordering AI, run live";
const description = "Assume the AI is already fooled. Run 12 attacks on Twiggy's real MCP server, such as invented confirmations and hidden allergens, and see what the code blocks.";
export const metadata: Metadata = {
  title, description, alternates: { canonical: "/trust" },
  openGraph: { type: "website", siteName: "Twiggy Genie", locale: "en_IN", title, description, url: "/trust", images: "/opengraph-image" },
  twitter: { card: "summary_large_image", title, description },
};

export default ({ children }: { children: React.ReactNode }) => children;
