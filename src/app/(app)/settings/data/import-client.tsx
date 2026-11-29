"use client";
import { useState, useTransition } from "react";
import { Loader2, Upload } from "lucide-react";
import { Alert, Button, Field, Select, Table } from "@/components/ui";
import { useToast } from "@/components/client/toast";
import { commitImportAction, previewImportAction } from "../actions";

type Preview = { jobId: string; total: number; valid: number; invalid: number; duplicates: number; errors: { row: number; field?: string; message: string; duplicate?: boolean }[] };
export function ImportClient({ kinds }: { kinds: { key: string; label: string }[] }) {
  const [preview, setPreview] = useState<Preview | null>(null); const [err, setErr] = useState<string | null>(null); const [done, setDone] = useState<string | null>(null);
  const [kind, setKind] = useState(kinds[0].key); const [pending, start] = useTransition(); const toast = useToast();
  return (
    <div className="space-y-3">
      <form className="grid gap-3 sm:grid-cols-[200px_1fr_auto] sm:items-end" onSubmit={(e) => { e.preventDefault(); const fd = new FormData(e.currentTarget); setDone(null); start(async () => { const r = await previewImportAction(fd); if (r.ok) { setPreview(r.data as Preview); setErr(null); } else { setErr(r.error); setPreview(null); } }); }}>
        <Field label="Import"><Select name="kind" value={kind} onChange={(e) => { setKind(e.target.value); setPreview(null); }}>{kinds.map((k) => <option key={k.key} value={k.key}>{k.label}</option>)}</Select></Field>
        <Field label="File (.xlsx or .csv, max 3 MB)" hint={<a className="link" href={`/api/import-template?kind=${kind}`}>Download the {kinds.find((k) => k.key === kind)?.label} template</a>}><input name="file" type="file" accept=".xlsx,.csv" required className="input pt-1.5" /></Field>
        <Button disabled={pending}>{pending ? <Loader2 className="size-4 animate-spin" /> : <Upload className="size-4" />}Preview</Button>
      </form>
      {err && <Alert tone="danger">{err}</Alert>}
      {preview && (
        <div className="space-y-3">
          <div className="grid grid-cols-4 gap-2 text-center text-sm">
            {[["Rows", preview.total], ["Valid", preview.valid], ["Invalid", preview.invalid], ["Duplicates (skipped)", preview.duplicates]].map(([k, v]) => <div key={k} className="rounded-lg bg-slate-50 p-2"><p className="text-xs text-muted">{k}</p><p className="num text-lg font-bold">{v}</p></div>)}
          </div>
          {preview.errors.length > 0 && <div className="max-h-72 overflow-auto rounded-lg border border-line"><Table><thead><tr><th className="th">Row</th><th className="th">Field</th><th className="th">Problem</th></tr></thead><tbody>{preview.errors.map((e, i) => <tr key={i}><td className="td num">{e.row}</td><td className="td">{e.field}</td><td className={`td ${e.duplicate ? "text-warning" : "text-danger"}`}>{e.message}</td></tr>)}</tbody></Table></div>}
          {preview.valid > 0 && !done && <Button disabled={pending} onClick={() => start(async () => { const r = await commitImportAction(preview.jobId); if (r.ok) { setDone(`${r.data.created} records imported.`); toast("success", "Import completed."); } else setErr(r.error); })}>{pending && <Loader2 className="size-4 animate-spin" />}Import {preview.valid} valid row(s)</Button>}
          {done && <Alert tone="success">{done}</Alert>}
          <p className="text-xs text-muted">Only valid rows are imported, all together in one transaction. Rows with errors or duplicates are never imported or overwritten.</p>
        </div>
      )}
    </div>
  );
}
