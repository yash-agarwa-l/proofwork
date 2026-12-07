import { Skeleton } from "@/components/ui";

export default function Loading() {
  return (
    <div role="status" aria-label="Loading">
      <Skeleton className="h-12 w-56" />
      <Skeleton className="mt-4 h-4 w-full max-w-md" />
      <div className="mt-8 grid gap-6 lg:grid-cols-[13rem_minmax(0,1fr)] lg:gap-12">
        <Skeleton className="h-14 w-full lg:h-56" />
        <div className="grid max-w-3xl gap-6">
          <Skeleton className="h-9 w-48" />
          <Skeleton className="h-4 w-full max-w-lg" />
          <div className="divide-y border-y">
            {[0, 1, 2].map((i) => <div key={i} className="grid gap-3 py-4"><Skeleton className="h-5 w-24" /><Skeleton className="h-8 w-3/5" /></div>)}
          </div>
        </div>
      </div>
    </div>
  );
}
