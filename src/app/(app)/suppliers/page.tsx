import { requireUser } from "@/server/auth";
import { PartyList } from "@/components/parties/party-pages";
export const metadata = { title: "Suppliers" };
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requireUser("suppliers.view");
  return <PartyList kind="supplier" s={s} sp={await searchParams} />;
}
