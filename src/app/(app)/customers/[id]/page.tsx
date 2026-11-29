import { requireUser } from "@/server/auth";
import { PartyDetail } from "@/components/parties/party-pages";
export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requireUser("customers.view");
  return <PartyDetail kind="customer" s={s} id={(await params).id} sp={await searchParams} />;
}
