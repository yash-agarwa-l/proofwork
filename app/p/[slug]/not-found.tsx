import type { Metadata } from "next";

export const metadata: Metadata = { title: "Page not available", robots: { index: false, follow: false } };

/** The same for unknown, expired and turned-off pages. It says nothing about who the page was for. */
export default function Gone() {
  return (
    <div className="mx-auto max-w-xl py-24 text-center">
      <h1 className="text-xl font-semibold">This page is no longer available</h1>
    </div>
  );
}
