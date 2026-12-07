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
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "center", padding: 80, background: "#f6f8f7", color: "#16211d" }}>
        <div style={{ fontSize: 72, fontWeight: 700 }}>{lines.big}</div>
        {lines.mid && <div style={{ fontSize: 44, marginTop: 8, color: "#0b6b4f" }}>{lines.mid}</div>}
        {lines.small && <div style={{ fontSize: 34, marginTop: 40, color: "#56645e" }}>{lines.small.slice(0, 110)}</div>}
      </div>
    ),
    size,
  );
}
