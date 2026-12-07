import { parse } from "csv-parse/sync";
import { HttpError } from "@/lib/http";

export const MAX_BYTES = 1_000_000;
export const MAX_ROWS = 2000;

export interface ContactInput { name: string; college: string | null; company: string | null; community: string | null }

const norm = (h: string) => h.toLowerCase().replace(/[^a-z]+/g, " ").trim();
const NAME = ["name", "full name", "contact", "contact name", "person"];
const FIRST = ["first name", "firstname", "first"];
const LAST = ["last name", "lastname", "last", "surname"];
const COLLEGE = ["college", "university", "school", "institution", "education", "alma mater"];
const COMPANY = ["company", "organization", "organisation", "employer", "current company", "workplace"];
const COMMUNITY = ["community", "communities", "group", "club"];

const find = (header: string[], names: string[]) => header.findIndex((h) => names.includes(h));

/**
 * Reads a contact list. Only name, college, company and community columns are
 * ever read, so email addresses and other columns are dropped here.
 * Notes above the header (LinkedIn's export has some) are skipped.
 */
export function parseContactsCsv(text: string): { rows: ContactInput[]; skipped: number } {
  if (Buffer.byteLength(text) > MAX_BYTES) throw new HttpError(400, "That file is over 1 MB.", "too_big");
  let records: string[][];
  try {
    records = parse(text.replace(/^﻿/, ""), { relax_column_count: true, skip_empty_lines: true, relax_quotes: true, trim: true }) as string[][];
  } catch {
    throw new HttpError(400, "That file could not be read as a CSV.", "bad_csv");
  }
  const headerAt = records.slice(0, 20).findIndex((r) => {
    const h = r.map(norm);
    return find(h, NAME) >= 0 || (find(h, FIRST) >= 0 && find(h, LAST) >= 0);
  });
  if (headerAt < 0) throw new HttpError(400, "Could not find a name column. Use a header such as name, college, company, community.", "no_header");
  const header = records[headerAt]!.map(norm);
  const data = records.slice(headerAt + 1);
  if (data.length > MAX_ROWS) throw new HttpError(400, `That file has more than ${MAX_ROWS} rows.`, "too_many");
  const col = { name: find(header, NAME), first: find(header, FIRST), last: find(header, LAST), college: find(header, COLLEGE), company: find(header, COMPANY), community: find(header, COMMUNITY) };
  const cell = (r: string[], i: number) => (i >= 0 ? (r[i] ?? "").trim().slice(0, 200) : "");
  const rows: ContactInput[] = [];
  let skipped = 0;
  for (const r of data) {
    const name = cell(r, col.name) || [cell(r, col.first), cell(r, col.last)].filter(Boolean).join(" ");
    if (!name) { skipped++; continue; }
    rows.push({ name, college: cell(r, col.college) || null, company: cell(r, col.company) || null, community: cell(r, col.community) || null });
  }
  return { rows, skipped };
}
