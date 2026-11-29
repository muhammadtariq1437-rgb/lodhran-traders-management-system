"use client";
import { useState } from "react";
import { Download, MessageCircle, Share2, Loader2 } from "lucide-react";
import { useToast } from "./toast";

/**
 * WhatsApp sharing without false automation claims: opens the customer's chat with a summary;
 * native share attaches the PDF where the device supports it; otherwise the user downloads and attaches it.
 */
export function ShareDocument({ pdfUrl, fileName, waHref, summary }: { pdfUrl: string; fileName: string; waHref: string; summary: string }) {
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  async function nativeShare() {
    setBusy(true);
    try {
      const res = await fetch(pdfUrl, { credentials: "same-origin" });
      if (!res.ok) throw new Error("PDF could not be generated.");
      const blob = await res.blob();
      const file = new File([blob], fileName, { type: "application/pdf" });
      const nav = navigator as Navigator & { canShare?: (d: unknown) => boolean };
      if (nav.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], text: summary, title: fileName });
      } else {
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob); a.download = fileName; a.click();
        toast("info", "This device cannot attach files directly. The PDF was downloaded — attach it in WhatsApp.");
      }
    } catch (e) {
      if ((e as Error).name !== "AbortError") toast("error", (e as Error).message);
    } finally { setBusy(false); }
  }
  const cls = "inline-flex h-9 items-center gap-1.5 rounded-lg border border-line bg-white px-3 text-sm font-semibold hover:bg-slate-50";
  return (
    <div id="share" className="flex flex-wrap gap-2">
      <a className={`${cls} border-green-600/30 text-green-700`} href={waHref} target="_blank" rel="noopener noreferrer"><MessageCircle className="size-4" />WhatsApp</a>
      <button type="button" className={cls} onClick={nativeShare} disabled={busy}>{busy ? <Loader2 className="size-4 animate-spin" /> : <Share2 className="size-4" />}Share PDF</button>
      <a className={cls} href={`${pdfUrl}${pdfUrl.includes("?") ? "&" : "?"}download=1`}><Download className="size-4" />Download</a>
    </div>
  );
}
