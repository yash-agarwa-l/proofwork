import { ImageResponse } from "next/og";
import { loadProofPage } from "@/lib/tracking/page-data";

export const alt = "Proof page";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const dynamic = "force-dynamic";

export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const data = await loadProofPage((await params).slug);
  // Unknown, expired and turned-off pages all get the same blank card.
  const lines = data
    ? { big: data.candidate.name, mid: `for ${data.startupName}`, small: data.items[0]?.title ?? data.candidate.headline ?? "" }
    : { big: "Proofwork", mid: "", small: "" };
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "center", padding: 80, background: "#faf8f3", color: "#1c1b19", borderLeft: "16px solid #1c1b19" }}>
        <div style={{ fontSize: 84, lineHeight: 1.05 }}>{lines.big.slice(0, 60)}</div>
        {lines.mid && <div style={{ fontSize: 40, marginTop: 24, color: "#1f5f4a" }}>{lines.mid.slice(0, 70)}</div>}
        {lines.small && (
          <div style={{ display: "flex", marginTop: 48 }}>
            <div style={{ fontSize: 34, background: "#ffe8a3", padding: "4px 12px" }}>{lines.small.slice(0, 90)}</div>
          </div>
        )}
      </div>
    ),
    size,
  );
}
