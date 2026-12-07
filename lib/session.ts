import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { eq } from "drizzle-orm";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getDb, schema } from "@/db/client";
import type { Candidate } from "@/db/schema";
import { getEnv } from "./env";
import { HttpError } from "./http";

const VISITOR = "pw_visitor";
const OWNER = "pw_owner";
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
const cookieOptions = { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/" } as const;

/** The visitor's own candidate, or null. Never look a candidate up by an id from the request. */
export async function getCandidate(): Promise<Candidate | null> {
  const token = (await cookies()).get(VISITOR)?.value;
  if (!token) return null;
  const db = await getDb();
  const [row] = await db.select().from(schema.candidate).where(eq(schema.candidate.sessionHash, hash(token))).limit(1);
  return row ?? null;
}

/** For API routes. */
export async function requireCandidate(): Promise<Candidate> {
  const c = await getCandidate();
  if (!c) throw new HttpError(401, "Start from the home page first.", "no_session");
  return c;
}

/** For pages. */
export async function requireCandidatePage(): Promise<Candidate> {
  return (await getCandidate()) ?? redirect("/");
}

/** Route handlers only: creates an empty candidate and sets the cookie. */
export async function startSession(): Promise<Candidate> {
  const token = randomBytes(32).toString("base64url");
  const db = await getDb();
  const [row] = await db.insert(schema.candidate).values({ sessionHash: hash(token) }).returning();
  (await cookies()).set(VISITOR, token, { ...cookieOptions, maxAge: 60 * 60 * 24 * 30 });
  return row!;
}

export async function endSession() {
  (await cookies()).delete(VISITOR);
}

const ownerToken = (passcode: string) => hash(`proofwork-owner:${passcode}`);
const same = (a: string, b: string) => timingSafeEqual(Buffer.from(hash(a)), Buffer.from(hash(b)));

export async function isOwner(): Promise<boolean> {
  const { OWNER_PASSCODE } = getEnv();
  const token = (await cookies()).get(OWNER)?.value;
  return Boolean(OWNER_PASSCODE && OWNER_PASSCODE.length >= 12 && token && same(token, ownerToken(OWNER_PASSCODE)));
}

export async function requireOwner() {
  if (!(await isOwner())) throw new HttpError(403, "Only the owner can do this.", "owner_only");
}

export async function signInOwner(passcode: string) {
  const { OWNER_PASSCODE } = getEnv();
  if (!OWNER_PASSCODE || OWNER_PASSCODE.length < 12) throw new HttpError(403, "Set an OWNER_PASSCODE of at least 12 characters first.", "owner_unset");
  if (!same(passcode, OWNER_PASSCODE)) throw new HttpError(403, "That passcode is not right.", "owner_wrong");
  (await cookies()).set(OWNER, ownerToken(OWNER_PASSCODE), { ...cookieOptions, maxAge: 60 * 60 * 12 });
}

export async function signOutOwner() {
  (await cookies()).delete(OWNER);
}

/** Founder addresses are masked for everyone except the owner. */
export function maskEmail(address: string): string {
  const [local = "", domain = ""] = address.split("@");
  return `${local.slice(0, 1)}•••@${domain}`;
}
