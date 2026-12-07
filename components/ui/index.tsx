"use client";

import type { VariantProps } from "class-variance-authority";
import { X } from "lucide-react";
import { Dialog as D } from "radix-ui";
import type { ComponentProps, ReactNode } from "react";
import type { EmailClass, OutreachStatus } from "@/lib/contracts";
import { EMAIL_CLASS_LABEL, STATUS_LABEL } from "@/lib/labels";
import { cn } from "@/lib/utils";
import { buttonStyles } from "./button-styles";

export function Button({ className, variant, size, type = "button", ...props }: ComponentProps<"button"> & VariantProps<typeof buttonStyles>) {
  return <button type={type} className={cn(buttonStyles({ variant, size }), className)} {...props} />;
}

const field = "w-full rounded-md border border-ink/25 bg-card px-3 text-base placeholder:text-muted hover:border-ink/50 disabled:opacity-60 sm:text-sm";
export const Input = ({ className, ...p }: ComponentProps<"input">) => <input className={cn(field, "h-10", className)} {...p} />;
export const Textarea = ({ className, ...p }: ComponentProps<"textarea">) => <textarea className={cn(field, "min-h-24 py-2 leading-relaxed", className)} {...p} />;
export const Select = ({ className, ...p }: ComponentProps<"select">) => <select className={cn(field, "h-10", className)} {...p} />;

/** Label, control and optional help or error text. Give the control the same id. */
export function Field({ id, label, help, error, children }: { id: string; label: string; help?: string; error?: string; children: ReactNode }) {
  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">{label}</label>
      {children}
      {help && !error && <p className="text-sm text-muted">{help}</p>}
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </div>
  );
}

const tones = {
  neutral: "border-line bg-card text-ink",
  verified: "border-verified/30 bg-verified-soft text-verified",
  highlight: "border-ink/15 bg-highlight text-ink",
  danger: "border-danger/30 bg-danger-soft text-danger",
};
/** The older names still work: proof is verified, caution is highlight, flag is danger. */
const alias = { proof: "verified", caution: "highlight", flag: "danger" } as const;
export type Tone = keyof typeof tones | keyof typeof alias;
const toneClass = (t: Tone) => tones[t in alias ? alias[t as keyof typeof alias] : (t as keyof typeof tones)];

export const Badge = ({ tone = "neutral", className, ...p }: ComponentProps<"span"> & { tone?: Tone }) => (
  <span className={cn("inline-flex items-center gap-1 rounded-sm border px-2 py-0.5 font-mono text-xs whitespace-nowrap", toneClass(tone), className)} {...p} />
);

const STATUS_TONE: Record<OutreachStatus, Tone> = {
  draft: "neutral", scheduled: "neutral", sending: "neutral", sent: "neutral", viewed: "highlight", replied: "verified", meeting: "verified",
  no_reply: "neutral", declined: "danger", bounced: "danger",
};
/** The one way to show where an email stands. */
export const StatusBadge = ({ status }: { status: OutreachStatus }) => <Badge tone={STATUS_TONE[status]}>{STATUS_LABEL[status]}</Badge>;

const EMAIL_TONE: Record<EmailClass, Tone> = { verified: "verified", risky: "highlight", guess: "neutral", invalid: "danger" };
/** How sure we are of the founder's address. */
export const EmailClassBadge = ({ value, confidence }: { value: EmailClass | null; confidence?: number | null }) =>
  value ? <Badge tone={EMAIL_TONE[value]}>{EMAIL_CLASS_LABEL[value]} email{confidence ? <span className="font-mono">{confidence}</span> : null}</Badge> : <Badge>No email found</Badge>;

export const Card = ({ className, ...p }: ComponentProps<"div">) => <div className={cn("rounded-sm border border-ink/10 bg-card p-4 shadow-sm sm:p-6", className)} {...p} />;

export const Notice = ({ tone = "neutral", className, ...p }: ComponentProps<"div"> & { tone?: Tone }) => (
  <div role={tone === "flag" || tone === "danger" ? "alert" : "status"} className={cn("rounded-md border px-4 py-3 text-sm", toneClass(tone), className)} {...p} />
);

/** Nothing here yet, what that means, and the next thing to do. */
export function EmptyState({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="grid justify-items-start gap-2 rounded-lg border border-dashed border-ink/25 p-6 sm:p-8">
      <p className="font-display text-2xl">{title}</p>
      {children && <div className="max-w-prose text-muted">{children}</div>}
      {action && <div className="mt-2 flex flex-wrap gap-2">{action}</div>}
    </div>
  );
}
export const Empty = EmptyState;

/** Use in error.tsx files. */
export function ErrorState({ title = "This page did not load", children, retry }: { title?: string; children?: ReactNode; retry?: () => void }) {
  return (
    <div role="alert" className="grid justify-items-start gap-2 rounded-lg border border-danger/40 bg-card p-6 sm:p-8">
      <p className="font-display text-2xl">{title}</p>
      <div className="max-w-prose text-muted">{children ?? "Your work is saved. Try loading it again."}</div>
      {retry && <Button variant="secondary" className="mt-2" onClick={retry}>Try again</Button>}
    </div>
  );
}

export const Skeleton = ({ className, ...p }: ComponentProps<"div">) => <div aria-hidden className={cn("animate-pulse rounded-sm bg-line", className)} {...p} />;

/** Title and a few ruled rows. Use in loading.tsx files that have no closer match. */
export function PageSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div role="status" aria-label="Loading">
      <Skeleton className="h-10 w-56" />
      <Skeleton className="mt-4 h-4 w-full max-w-md" />
      <div className="mt-8 divide-y border-y">
        {Array.from({ length: rows }, (_, i) => <div key={i} className="grid gap-3 py-6"><Skeleton className="h-5 w-2/5" /><Skeleton className="h-4 w-4/5" /></div>)}
      </div>
    </div>
  );
}

export function PageHeader({ title, description, actions }: { title: string; description?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="mb-12 flex flex-wrap items-end justify-between gap-4">
      <div className="max-w-2xl">
        <h1 className="text-5xl sm:text-6xl">{title}</h1>
        {description && <p className="mt-3 text-muted">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </header>
  );
}

export function Dialog({ open, onOpenChange, title, description, children }: { open: boolean; onOpenChange: (open: boolean) => void; title: string; description?: string; children: ReactNode }) {
  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-40 bg-ink/40" />
        <D.Content {...(description ? {} : { "aria-describedby": undefined })} className="fixed top-1/2 left-1/2 z-50 max-h-[85dvh] w-[calc(100vw-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-lg border border-ink/25 bg-card p-6">
          <D.Title className="pr-8 font-display text-2xl">{title}</D.Title>
          {description && <D.Description className="mt-1 text-sm text-muted">{description}</D.Description>}
          <div className="mt-4">{children}</div>
          <D.Close aria-label="Close" className="absolute top-4 right-4 rounded p-1 hover:bg-ink/5"><X className="size-4" /></D.Close>
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}

/** Slides up from the bottom on a phone. On wide screens prefer a panel in the page. */
export function BottomSheet({ open, onOpenChange, title, children }: { open: boolean; onOpenChange: (open: boolean) => void; title: string; children: ReactNode }) {
  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-40 bg-ink/40" />
        <D.Content aria-describedby={undefined} className="fixed inset-x-0 bottom-0 z-50 max-h-[80dvh] overflow-y-auto rounded-t-lg border-t border-ink/25 bg-card p-6 pb-8">
          <D.Title className="pr-10 font-display text-2xl">{title}</D.Title>
          <div className="mt-4">{children}</div>
          <D.Close aria-label="Close" className="absolute top-4 right-4 rounded-sm p-2 hover:bg-ink/5"><X className="size-4" /></D.Close>
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}
