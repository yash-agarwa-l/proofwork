import type { Metadata } from "next";
import { Schibsted_Grotesk } from "next/font/google";
import { Suspense, type ReactNode } from "react";
import { CostMeter } from "@/components/cost-meter";
import { Footer } from "@/components/footer";
import { Nav } from "@/components/nav";
import "./globals.css";

const body = Schibsted_Grotesk({ subsets: ["latin"], variable: "--font-body" });

export const metadata: Metadata = {
  title: { default: "Proofwork", template: "%s · Proofwork" },
  description: "Cold emails to Indian startup founders where every sentence is tied to a fact.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en-IN" className={body.variable}>
      <body className="flex min-h-dvh flex-col font-sans antialiased">
        <Nav />
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-10 sm:px-6">{children}</main>
        <Footer><Suspense><CostMeter /></Suspense></Footer>
      </body>
    </html>
  );
}
