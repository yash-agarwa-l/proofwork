import { Skeleton } from "@/components/ui";

export default function Loading() {
  return (
    <div role="status" aria-label="Loading">
      <Skeleton className="h-10 w-56" />
      <Skeleton className="mt-4 h-4 w-full max-w-md" />
      <Skeleton className="mt-8 h-16 w-full border-y" />
      <div className="mt-8 grid gap-4 lg:grid-cols-5">
        {Array.from({ length: 5 }, (_, i) => (
          <div key={i} className="grid content-start gap-4">
            <Skeleton className="h-6 w-24" />
            {i < 3 && <Skeleton className="h-48 w-full" />}
          </div>
        ))}
      </div>
    </div>
  );
}
