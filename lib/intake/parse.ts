import { cvError, MAX_CV_BYTES, MIN_CV_CHARS } from "./errors";

export type CvFormat = "pdf" | "docx";

/** Decides the format from the first bytes. The file name and declared type are ignored. */
export function sniffFormat(buf: Uint8Array): CvFormat | null {
  const head = Buffer.from(buf.subarray(0, 1024)).toString("latin1");
  if (head.includes("%PDF-")) return "pdf";
  if (buf.length > 4 && buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04) {
    // File names inside a zip are stored in plain text, so this tells a Word file from any other zip.
    if (Buffer.from(buf).includes("word/document.xml")) return "docx";
  }
  return null;
}

async function pdfText(buf: Uint8Array): Promise<string> {
  const { extractText, getDocumentProxy } = await import("unpdf");
  try {
    const pdf = await getDocumentProxy(new Uint8Array(buf));
    const { text } = await extractText(pdf, { mergePages: true });
    return text;
  } catch (e) {
    if (e instanceof Error && /password/i.test(`${e.name} ${e.message}`)) {
      throw cvError(422, "pdf_password", "This PDF is password protected. Fill in the form below instead.");
    }
    throw cvError(422, "pdf_unreadable", "We could not read this PDF. Fill in the form below instead.");
  }
}

async function docxText(buf: Uint8Array): Promise<string> {
  const mammoth = (await import("mammoth")).default;
  try {
    const { value } = await mammoth.extractRawText({ buffer: Buffer.from(buf) });
    return value;
  } catch {
    throw cvError(422, "docx_unreadable", "We could not read this Word file. Fill in the form below instead.");
  }
}

/** Plain text of a CV. Throws an HttpError with a code, and the caller stores nothing. */
export async function parseCv(buf: Uint8Array): Promise<{ format: CvFormat; text: string }> {
  if (buf.length === 0) throw cvError(400, "wrong_type", "That file is empty.");
  if (buf.length > MAX_CV_BYTES) throw cvError(413, "file_too_large", "That file is over 4 MB. Use a smaller PDF or Word file.");
  const format = sniffFormat(buf);
  if (!format) throw cvError(415, "wrong_type", "Only PDF and Word (.docx) files work.");
  const raw = format === "pdf" ? await pdfText(buf) : await docxText(buf);
  const text = raw.replace(/\u0000/g, "").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  if (text.length < MIN_CV_CHARS) {
    throw cvError(422, "cv_empty", "We found almost no text in this file. It may be a scan. Fill in the form below instead.");
  }
  return { format, text: text.slice(0, 60_000) };
}
