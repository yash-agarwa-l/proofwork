const ROLE_LOCALS = new Set([
  "info", "hello", "hi", "contact", "careers", "career", "jobs", "hiring", "admin", "support", "help", "sales", "team", "press", "media",
  "marketing", "billing", "accounts", "office", "mail", "enquiries", "inquiries", "founders", "partners", "legal", "privacy", "security",
  "abuse", "postmaster", "hostmaster", "webmaster", "noreply", "no-reply", "donotreply", "feedback", "talent", "people", "hr",
]);

/** Shared mailboxes, which are not a person. */
export const isRoleLocal = (local: string) => ROLE_LOCALS.has(local.toLowerCase());
export const isRoleAddress = (address: string) => isRoleLocal(address.split("@")[0] ?? "");

const DISPOSABLE = new Set([
  "mailinator.com", "guerrillamail.com", "guerrillamail.net", "10minutemail.com", "tempmail.com", "temp-mail.org", "throwawaymail.com",
  "yopmail.com", "trashmail.com", "sharklasers.com", "getnada.com", "maildrop.cc", "dispostable.com", "fakeinbox.com", "mailnesia.com",
  "mintemail.com", "mohmal.com", "emailondeck.com", "tempinbox.com", "spamgourmet.com",
]);

export function isDisposableDomain(domain: string): boolean {
  const d = domain.toLowerCase().replace(/\.$/, "");
  return [...DISPOSABLE].some((x) => d === x || d.endsWith(`.${x}`));
}
