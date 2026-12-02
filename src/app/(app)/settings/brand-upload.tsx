"use client";
import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Trash2, Upload } from "lucide-react";
import { Button } from "@/components/ui";
import { useToast } from "@/components/client/toast";
import { removeBrandAction, uploadBrandAction } from "./actions";

/** Upload or remove the business logo / stamp that prints on bills. */
export function BrandUpload({ kind, label, hint, has, version }: { kind: "logo" | "stamp"; label: string; hint: string; has: boolean; version: string }) {
  const input = useRef<HTMLInputElement>(null);
  const [pending, start] = useTransition();
  const [v, setV] = useState(version);
  const toast = useToast(); const router = useRouter();
  const upload = (file: File) => start(async () => {
    const fd = new FormData(); fd.set("file", file);
    const r = await uploadBrandAction(kind, fd);
    if (r.ok) { toast("success", r.message ?? "Saved."); setV(String(Date.now())); router.refresh(); } else toast("error", r.error);
  });
  return (
    <div className="flex items-center gap-3">
      <div className="grid size-20 shrink-0 place-items-center overflow-hidden rounded-lg border border-line bg-white">
        {has ? <img src={`/api/brand/${kind}?v=${v}`} alt={label} className="max-h-full max-w-full object-contain" /> : <span className="px-2 text-center text-[11px] text-muted">No {kind}</span>}
      </div>
      <div className="min-w-0 space-y-1.5">
        <p className="text-sm font-semibold">{label}</p>
        <p className="text-xs text-muted">{hint}</p>
        <div className="flex flex-wrap gap-2">
          <input ref={input} type="file" accept="image/png,image/jpeg" className="hidden" aria-label={`Choose ${kind} picture`} onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(f); e.target.value = ""; }} />
          <Button type="button" size="sm" variant="secondary" disabled={pending} onClick={() => input.current?.click()}>{pending ? <Loader2 className="size-4 animate-spin" /> : <Upload className="size-4" />}{has ? "Change" : "Upload"}</Button>
          {has && <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={() => start(async () => { const r = await removeBrandAction(kind); if (r.ok) { toast("success", "Removed."); router.refresh(); } else toast("error", r.error); })}><Trash2 className="size-4 text-danger" />Remove</Button>}
        </div>
      </div>
    </div>
  );
}
