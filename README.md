# Proofwork

Proofwork helps students and early-career engineers write cold emails to Indian startup founders, where **every claim is tied to a fact you can check**. A sentence that needs a source and does not have one cannot be sent.

**Live demo:** https://proofwork-brown.vercel.app. Choose "Try the sample profile". It never emails real founders.

## What it does

1. **Your background.** Upload a CV, import GitHub, or fill in a form. You confirm each fact before it can be used in an email.
2. **Who to write to.** 68 founders at 37 Indian startups are ranked by what you have in common. Each reason links to the facts behind it, and you can change how much each signal matters.
3. **The email.** A short draft in which each sentence shows its source. Names, funding rounds and numbers that its sources do not support are flagged, and flagged sentences block sending.
4. **The proof page.** Each email links to a page with your most relevant work for that startup. It contains no personal data about the founder.
5. **What happened.** The outreach page shows what was sent, viewed and answered. Link scanners are not counted as views.

## Run it locally

You need Node 22 or newer and pnpm. No accounts, keys or database are needed.

```bash
pnpm install
pnpm db:setup
pnpm dev
```

Open http://localhost:3000. Without any settings the app uses an embedded Postgres database (PGlite), template drafts and simulated sends. To change that, copy `.env.example` to `.env.local`:

| Setting | Effect |
|---|---|
| `DATABASE_URL` | Uses a real Postgres database, such as Neon. Required in production. |
| `LLM_PROVIDER=groq` and `GROQ_API_KEY` | Drafts are written by an open-weight model. If it fails or is rate limited, the template is used. |
| `LLM_PROVIDER=ollama` | Uses a model on your own machine. |
| `MAIL_TRANSPORT=gmail`, `GMAIL_USER`, `GMAIL_APP_PASSWORD` | Sends through Gmail, still only to `SEND_ALLOWLIST` in demo mode. |
| `GITHUB_TOKEN` | Raises GitHub's limit of 60 requests an hour for the import. |
| `OWNER_PASSCODE` | At least 12 characters. Lets you see full addresses, delete founders and edit the do-not-contact list. |
| `CRON_SECRET` | At least 16 characters. Needed for scheduled sends and reply detection. |

## Demo mode

`DEMO_MODE` is on unless it is set to exactly `false`. While it is on:

- every email goes to the first address in `SEND_ALLOWLIST`, with the intended recipient in the subject
- the mail module refuses any other recipient, whichever part of the app calls it
- turning it off also needs `ALLOW_REAL_SENDS=yes-i-understand`, or the app does not start

## Finding founder emails

```bash
pnpm email-finder --dry-run
pnpm email-finder --limit 20 --max-probes 50
```

This runs on your own machine, because most hosts block port 25. It guesses likely addresses, looks up the mail server and asks whether the recipient exists. It never sends a message. Full results stay in `.private/`, which git ignores. The [public report](reports/email-verification.md) masks every address.

## How it fits together

```mermaid
flowchart LR
  CV[CV, GitHub, form] --> Facts[Confirmed facts and proof]
  Seed[Sourced startup data] --> Match[Ranking with reasons]
  Facts --> Match
  Match --> Draft[Draft: model or template]
  Facts --> Draft
  Draft --> Check[Source check and rules]
  Check -->|flagged| Draft
  Check -->|clean| Gates[Send gates and demo guard]
  Finder[Email finder, local] --> Gates
  Gates --> Mail[Gmail or simulated]
  Gates --> Page[Proof page]
  Page --> Board[Outreach page]
  Mail --> Board
```

Next.js 16, TypeScript, Postgres with Drizzle, Tailwind, zod, Vitest and Playwright.

| Folder | Contents |
|---|---|
| `lib/facts` | Fact ids, sources and name matching, shared by everything else |
| `lib/matching` | Scoring, with no database or network access |
| `lib/compose`, `lib/grounding`, `lib/lint` | Drafting, the source check and the writing rules |
| `lib/mail` | The only code that can send email, and the checks before it |
| `lib/emailfinder`, `scripts/` | Finding and checking addresses |
| `lib/tracking`, `lib/mailbox`, `lib/schedule` | Proof page views, replies and scheduled work |
| `data/seed` | Startups, founders and a source for each fact |

## Checks

```bash
pnpm typecheck && pnpm lint && pnpm test
pnpm e2e              # full flow in Chrome, against APP_BASE_URL
pnpm eval:grounding   # the source check against hand-labelled examples
```

- [Seed data check](reports/seed-check.md): the facts that emails can quote, compared with their source pages
- [Source check results](reports/grounding-eval.md), and the [first run](reports/grounding-eval-first-run.md) before any fixes

`pnpm eval:grounding` exits with an error on purpose: one labelled case is still missed, and its label was not changed to hide that.

## Known limits

- The source check compares names, numbers and funding claims. It cannot judge meaning, so "your team doubled this year" passes if the sentence cites any fact.
- About 70% of the startups' mail servers accept any address, so most founder addresses stay a guess.
- There are no accounts. A profile belongs to one browser and is lost with its cookie.
- GitHub import does not prove that the account is yours.
- Most startups in the data are Y Combinator companies, because their pages state founders' backgrounds.
- The scheduled job runs through GitHub Actions and can be some minutes late.
