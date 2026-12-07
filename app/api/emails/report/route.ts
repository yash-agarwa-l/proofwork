import { EmailReport, getEmailReport } from "@/lib/emailfinder/service";
import { json, route } from "@/lib/http";
import { isOwner } from "@/lib/session";

/** Addresses are masked unless the owner is signed in. */
export const GET = route(async () => json(EmailReport, await getEmailReport({ reveal: await isOwner() })));
