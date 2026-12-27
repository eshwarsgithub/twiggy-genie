import type { Metadata } from "next";

export const metadata: Metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <main className="loading missing">
      <h1>This page isn&apos;t on the menu.</h1>
      <a className="button" href="/">Go to Genie</a>
    </main>
  );
}
