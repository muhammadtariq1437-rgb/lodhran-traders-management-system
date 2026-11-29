"use client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
export function AsOfInput() {
  const router = useRouter(); const path = usePathname(); const params = useSearchParams();
  return (
    <div><label className="label" htmlFor="asof">As of</label>
      <input id="asof" type="date" className="input w-40" defaultValue={params.get("asOf") ?? ""} onChange={(e) => { const n = new URLSearchParams(params.toString()); if (e.target.value) n.set("asOf", e.target.value); else n.delete("asOf"); router.replace(`${path}?${n}`); }} />
    </div>
  );
}
