/** Returns the URL only if it is http or https, so it is safe to put in an href. */
export function safeUrl(u: string | null | undefined): string | undefined {
  if (!u) return undefined;
  try {
    const p = new URL(u);
    return p.protocol === "https:" || p.protocol === "http:" ? p.href : undefined;
  } catch {
    return undefined;
  }
}

/** An X handle as a profile link. */
export function xUrl(handle: string | null | undefined): string | undefined {
  const h = handle?.trim().replace(/^@/, "");
  return h && /^\w{1,15}$/.test(h) ? `https://x.com/${h}` : undefined;
}
