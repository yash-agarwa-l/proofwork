import { Skeleton } from "@/components/ui";

export default function Loading() {
  return (
    <div role="status" aria-label="Loading drafts">
      <Skeleton className="h-12 w-72" />
      <Skeleton className="mt-4 h-4 w-full max-w-md" />
      <div className="mt-8 flex gap-2">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-10 w-28" />)}</div>
      <div className="mt-6 divide-y border-y">
        {[0, 1, 2, 3].map((i) => <div key={i} className="grid gap-2 py-4 pl-4"><Skeleton className="h-5 w-1/3" /><Skeleton className="h-5 w-24" /></div>)}
      </div>
    </div>
  );
}
