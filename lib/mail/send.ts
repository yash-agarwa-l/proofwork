/**
 * The only place that sends mail, and the only file that imports nodemailer.
 * Everything that could send to the wrong person is checked here, last, whoever the caller is.
 */
import { randomUUID } from "node:crypto";
import nodemailer from "nodemailer";
import type { SentMessage } from "@/lib/contracts";
import { getEnv } from "@/lib/env";

export const NO_ADDRESS = "no address found";
/** The recipient of a simulated demo send when no allowlist is set. Nothing is ever delivered to it. */
export const SIMULATED_INBOX = "demo-inbox@example.invalid";

export class MailError extends Error {
  constructor(message: string, public code = "mail_error") {
    super(message);
  }
}

export interface MailMessage {
  from: string;
  to: string;
  replyTo?: string;
  subject: string;
  text: string;
  messageId: string;
  inReplyTo?: string;
  references?: string[];
}
export interface Transport {
  sendMail(message: MailMessage): Promise<unknown>;
}

let injected: Transport | null = null;
/** Tests only. */
export function setTransportForTests(t: Transport | null) {
  injected = t;
}

const BAD_CHARS = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;
// One mailbox: no whitespace, control characters, commas, semicolons, angle brackets, quotes or brackets.
const ADDRESS = /^[^\s@,;<>"'()[\]\\:]+@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/i;

export function isValidAddress(value: unknown): value is string {
  return typeof value === "string" && value.length <= 254 && !BAD_CHARS.test(value) && ADDRESS.test(value);
}

/** One line, no control characters. */
export const oneLine = (s: string) => s.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, " ").replace(/\s{2,}/g, " ").trim();

function displayName(name: string): string {
  return oneLine(name).replace(/["<>\\,;:()[\]@]/g, "").trim().slice(0, 80);
}

function normalizeText(text: string): string {
  return text.replace(/\u0000/g, "").replace(/\r\n?/g, "\n");
}

export interface DeliverInput {
  /** The founder's real address, or null when none was found. */
  intendedTo: string | null;
  subject: string;
  text: string;
  candidate: { name: string; email?: string | null };
  /** Message-IDs of earlier emails in the conversation, oldest first. */
  thread?: string[];
}
export interface Delivery {
  via: "gmail" | "simulated";
  messageId: string;
  message: SentMessage;
}

/**
 * Last check before a transport is called. Reads the environment again, so it holds for any caller.
 * Throws when demo mode is on and the recipient is not on the allowlist.
 */
export function assertSafeToSend(message: Pick<MailMessage, "to">, via: "gmail" | "simulated") {
  const env = getEnv();
  const recipients = [message.to];
  if (recipients.length !== 1 || !isValidAddress(recipients[0])) throw new MailError("The message needs exactly one valid recipient.", "bad_recipient");
  if (!env.DEMO_MODE) return;
  const allowed = new Set(env.SEND_ALLOWLIST);
  if (via === "simulated" && allowed.size === 0) allowed.add(SIMULATED_INBOX);
  if (!allowed.has(recipients[0].toLowerCase())) throw new MailError("Demo mode only sends to the allowlist.", "not_allowlisted");
}

function gmailTransport(): Transport {
  const env = getEnv();
  const t = nodemailer.createTransport({
    host: "smtp.gmail.com",
    port: 465,
    secure: true,
    auth: { user: env.GMAIL_USER, pass: env.GMAIL_APP_PASSWORD },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
    disableFileAccess: true,
    disableUrlAccess: true,
  });
  return { sendMail: (m) => t.sendMail({ from: m.from, to: m.to, replyTo: m.replyTo, subject: m.subject, text: m.text, messageId: m.messageId, inReplyTo: m.inReplyTo, references: m.references }) };
}

/** Builds the final message and sends it, or returns it unsent when the transport is simulated. */
export async function deliver(input: DeliverInput, opts: { transport?: Transport; forceSimulated?: boolean } = {}): Promise<Delivery> {
  const env = getEnv();
  const via = opts.forceSimulated ? "simulated" : env.MAIL_TRANSPORT;
  const intended = input.intendedTo === null ? null : input.intendedTo.trim();
  if (intended !== null && !isValidAddress(intended)) throw new MailError("The founder's address is not a valid email address.", "bad_recipient");
  if (intended === null && !(env.DEMO_MODE && via === "simulated")) {
    throw new MailError("There is no address to send to.", "no_address");
  }

  const intendedLabel = intended ?? NO_ADDRESS;
  let to: string;
  let subject = oneLine(input.subject);
  let text = normalizeText(input.text);
  if (env.DEMO_MODE) {
    to = env.SEND_ALLOWLIST[0] ?? (via === "simulated" ? SIMULATED_INBOX : "");
    subject = `[DEMO → ${intendedLabel}] ${subject}`;
    text = `[Demo mode: this email was meant for ${intendedLabel}. It was sent to you instead.]\n\n${text}`;
  } else {
    to = intended!;
  }

  const senderAddress = env.GMAIL_USER && isValidAddress(env.GMAIL_USER) ? env.GMAIL_USER : "sender@proofwork.invalid";
  const name = displayName(input.candidate.name);
  const from = name ? `${name} <${senderAddress}>` : senderAddress;
  const replyTo = isValidAddress(input.candidate.email) ? input.candidate.email : undefined;
  const messageId = `<${randomUUID()}@${senderAddress.split("@")[1]}>`;
  const message: MailMessage = { from: oneLine(from), to, replyTo, subject, text, messageId };
  const thread = (input.thread ?? []).filter((id) => /^<[^\s<>]+@[^\s<>]+>$/.test(id));
  if (thread.length > 0) Object.assign(message, { inReplyTo: thread.at(-1), references: thread });
  const stored: SentMessage = { from: message.from, to, intendedTo: intendedLabel, subject, text };

  // The last thing before any transport is called.
  assertSafeToSend(message, via);

  // Simulated means nothing is sent, whatever transport was given.
  if (via === "simulated") return { via, messageId, message: stored };
  const transport = opts.transport ?? injected ?? gmailTransport();
  try {
    await transport.sendMail(message);
  } catch (e) {
    // The error text can contain the address. Keep only a code.
    const code = typeof e === "object" && e && "code" in e ? String((e as { code: unknown }).code).slice(0, 40) : "unknown";
    console.error(`[mail] send failed (${code})`);
    throw new MailError("The mail server did not accept the message. Nothing was sent.", "send_failed");
  }
  return { via, messageId, message: stored };
}
