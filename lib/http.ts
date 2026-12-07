import { NextResponse } from "next/server";
import { z } from "zod";

export class HttpError extends Error {
  constructor(public status: number, message: string, public code?: string) {
    super(message);
  }
}

export const notFound = (what = "Not found") => new HttpError(404, what, "not_found");

/** Wraps a route handler so thrown errors become JSON `{ error, code }`. */
export function route<A extends unknown[]>(handler: (...args: A) => Promise<Response>) {
  return async (...args: A): Promise<Response> => {
    try {
      return await handler(...args);
    } catch (e) {
      if (e instanceof HttpError) return NextResponse.json({ error: e.message, code: e.code }, { status: e.status });
      if (e instanceof z.ZodError) return NextResponse.json({ error: z.prettifyError(e), code: "invalid_input" }, { status: 400 });
      console.error(e);
      return NextResponse.json({ error: "Something went wrong. Try again.", code: "internal" }, { status: 500 });
    }
  };
}

export async function readJson<T extends z.ZodType>(req: Request, schema: T): Promise<z.infer<T>> {
  const body = await req.json().catch(() => { throw new HttpError(400, "The request body is not valid JSON.", "invalid_json"); });
  return schema.parse(body);
}

/** Validates what we send, too. */
export function json<T extends z.ZodType>(schema: T, data: z.input<T>, init?: ResponseInit) {
  return NextResponse.json(schema.parse(data), init);
}

/** Use for path params, so a malformed id is a 404 and not a database error. */
export function uuidParam(value: string): string {
  if (!z.uuid().safeParse(value).success) throw notFound();
  return value;
}
