import { Skeleton } from "@/components/ui";

export default function Loading() {
  return (
    <div role="status" aria-label="Loading the email">
      <Skeleton className="h-4 w-40" />
      <Skeleton className="mt-3 h-12 w-full max-w-xl" />
      <div className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="rounded-lg border bg-card">
          {[0, 1, 2].map((i) => <div key={i} className="grid grid-cols-[4.5rem_1fr] gap-2 border-b px-4 py-3 sm:px-8"><Skeleton className="h-4 w-12" /><Skeleton className="h-5 w-2/3" /></div>)}
          <div className="grid gap-3 px-4 py-8 sm:px-8">{[0, 1, 2, 3, 4, 5].map((i) => <Skeleton key={i} className="h-5 w-full" />)}</div>
        </div>
        <div className="hidden gap-4 lg:grid"><Skeleton className="h-40 w-full" /><Skeleton className="h-48 w-full" /></div>
      </div>
    </div>
  );
}
