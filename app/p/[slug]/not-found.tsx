import type { Metadata } from "next";

export const metadata: Metadata = { title: "Page not available", robots: { index: false, follow: false } };

/** The same for unknown, expired and turned-off pages. It says nothing about who the page was for. */
export default function Gone() {
  return (
    <div className="mx-auto max-w-xl px-1 py-24 sm:py-32">
      <h1 className="text-4xl sm:text-5xl">This page is no longer available</h1>
      <p className="mt-4 text-muted">If someone sent you this link, you can ask them for a current one.</p>
    </div>
  );
}
