import { Skeleton } from "@/components/ui";

export default function Loading() {
  return (
    <div role="status" aria-label="Loading founder" className="grid gap-8">
      <div className="grid gap-3"><Skeleton className="h-4 w-28" /><Skeleton className="h-12 w-80 max-w-full" /><Skeleton className="h-5 w-56" /></div>
      <Skeleton className="h-8 w-full max-w-xl" />
      <Skeleton className="h-40 w-full" />
      <div className="divide-y border-y">{Array.from({ length: 4 }, (_, i) => <div key={i} className="py-4"><Skeleton className="h-4 w-4/5" /></div>)}</div>
    </div>
  );
}
