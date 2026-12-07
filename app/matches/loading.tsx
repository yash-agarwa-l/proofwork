import { Skeleton } from "@/components/ui";

export default function Loading() {
  return (
    <div role="status" aria-label="Loading matches">
      <Skeleton className="h-12 w-56" />
      <Skeleton className="mt-4 h-4 w-full max-w-md" />
      <div className="mt-8 divide-y border-y">
        {Array.from({ length: 5 }, (_, i) => (
          <div key={i} className="grid gap-4 py-6 lg:grid-cols-[2.5rem_minmax(0,3fr)_minmax(0,5fr)_minmax(0,5fr)] lg:gap-x-6">
            <Skeleton className="h-4 w-6" />
            <div className="grid gap-2"><Skeleton className="h-6 w-2/3" /><Skeleton className="h-4 w-1/2" /><Skeleton className="h-4 w-4/5" /></div>
            <Skeleton className="h-8 w-full" />
            <div className="flex gap-2"><Skeleton className="h-8 w-28" /><Skeleton className="h-8 w-36" /></div>
          </div>
        ))}
      </div>
    </div>
  );
}
