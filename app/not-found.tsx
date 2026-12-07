import Link from "next/link";
import { EmptyState } from "@/components/ui";
import { buttonStyles } from "@/components/ui/button-styles";

export default function NotFound() {
  return <EmptyState title="This page does not exist" action={<Link href="/matches" className={buttonStyles({ variant: "secondary" })}>Go to people</Link>}>The link may be old, or it belongs to a profile in another browser.</EmptyState>;
}
