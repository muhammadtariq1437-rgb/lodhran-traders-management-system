import { requireUser } from "@/server/auth";
import { PartyList } from "@/components/parties/party-pages";
export const metadata = { title: "Customers" };
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requireUser("customers.view");
  return <PartyList kind="customer" s={s} sp={await searchParams} />;
}
