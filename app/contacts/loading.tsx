import { Skeleton } from "@/components/ui";

export default function Loading() {
  return (
    <div role="status" aria-label="Loading contacts">
      <Skeleton className="h-12 w-64" />
      <Skeleton className="mt-4 h-4 w-full max-w-md" />
      <Skeleton className="mt-8 h-24 w-full" />
      <div className="mt-8 divide-y border-y">{Array.from({ length: 5 }, (_, i) => <div key={i} className="py-4"><Skeleton className="h-5 w-3/5" /></div>)}</div>
    </div>
  );
}
