import { ImapFlow } from "imapflow";
import { simpleParser } from "mailparser";
import { getEnv } from "@/lib/env";
import type { MailboxClient, MailboxQuery, RawMessage } from "./types";

const OP_TIMEOUT_MS = 20_000;
const MAX_SOURCE_BYTES = 256 * 1024;

function withTimeout<T>(p: Promise<T>, what: string): Promise<T> {
  let timer: NodeJS.Timeout;
  const timeout = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(`Mailbox ${what} timed out.`)), OP_TIMEOUT_MS); });
  return Promise.race([p, timeout]).finally(() => clearTimeout(timer));
}

/** Opens INBOX read-only. Nothing is marked, moved, deleted or written. */
export async function openImapMailbox(): Promise<MailboxClient> {
  const env = getEnv();
  if (env.MAIL_TRANSPORT !== "gmail" || !env.GMAIL_USER || !env.GMAIL_APP_PASSWORD) throw new Error("The mailbox is not configured.");
  const client = new ImapFlow({
    host: "imap.gmail.com", port: 993, secure: true,
    auth: { user: env.GMAIL_USER, pass: env.GMAIL_APP_PASSWORD },
    logger: false, connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 30_000, disableAutoIdle: true,
  });
  client.on("error", () => { /* surfaced by the pending call */ });
  let lock: { release(): void } | null = null;
  const close = async () => {
    try { lock?.release(); } catch { /* ignore */ }
    lock = null;
    try { await withTimeout(client.logout(), "logout"); } catch { client.close(); }
  };
  try {
    await withTimeout(client.connect(), "connect");
    lock = await withTimeout(client.getMailboxLock("INBOX", { readOnly: true }), "open");
  } catch (e) {
    await close();
    throw e;
  }
  return {
    async search(q: MailboxQuery) {
      const query: Record<string, unknown> = {};
      if (q.header) query.header = { [q.header.name]: q.header.value };
      if (q.from) query.from = q.from;
      if (q.contains) query.body = q.contains;
      if (q.since) query.since = q.since;
      const found = await withTimeout(client.search(query, { uid: true }), "search");
      return found || [];
    },
    async fetch(uid: number): Promise<RawMessage | null> {
      const m = await withTimeout(client.fetchOne(String(uid), { source: { maxLength: MAX_SOURCE_BYTES } }, { uid: true }), "fetch");
      if (!m || !m.source) return null;
      const parsed = await simpleParser(m.source);
      const headers: Record<string, string> = {};
      for (const [k, v] of parsed.headers) headers[k.toLowerCase()] = typeof v === "string" ? v : "";
      return { messageId: parsed.messageId ?? null, from: parsed.from?.value[0]?.address ?? "", headers, text: parsed.text ?? "" };
    },
    close,
  };
}
