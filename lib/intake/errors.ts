import { HttpError } from "@/lib/http";

export const MAX_CV_BYTES = 4 * 1024 * 1024;
export const MIN_CV_CHARS = 200;

export const cvError = (status: number, code: string, message: string) => new HttpError(status, message, code);
