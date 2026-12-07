import { getCandidate } from "@/lib/session";
import { Hero } from "./hero";
import { FinalCta, Footer, How, Numbers, Output, Receipts } from "./sections";

export default async function Home() {
  const candidate = await getCandidate();
  return (
    <>
      <Hero hasProfile={Boolean(candidate)} />
      <How />
      <Receipts />
      <Output />
      <Numbers />
      <FinalCta />
      <Footer />
    </>
  );
}
