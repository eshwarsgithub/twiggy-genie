import type { Metadata } from "next";

/** Each replay belongs to one user, so it stays out of search results. */
export const metadata: Metadata = { title: "How this order happened", robots: { index: false, follow: false } };

export default ({ children }: { children: React.ReactNode }) => children;
