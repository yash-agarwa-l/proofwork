import { Skeleton } from "@/components/ui";

export default function Loading() {
  return (
    <div role="status" aria-label="Loading" className="mx-auto max-w-2xl">
      <Skeleton className="h-10 w-72" />
      <Skeleton className="mt-4 h-4 w-full max-w-md" />
      <Skeleton className="mt-8 h-24 w-full" />
      <Skeleton className="mt-6 h-40 w-full" />
    </div>
  );
}
