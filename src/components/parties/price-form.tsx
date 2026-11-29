"use client";
import { useState } from "react";
import { Combobox } from "@/components/client/combobox";
import { ActionForm } from "@/components/client/forms";
import { Field, Input, Select } from "@/components/ui";
import { searchVariants, variantDetail } from "@/app/(app)/lookup-actions";
import type { ActionResult } from "@/lib/errors";

export function CustomerPriceForm({ customerId, action }: { customerId: string; action: (fd: FormData) => Promise<ActionResult<unknown>> }) {
  const [variantId, setVariantId] = useState<string | null>(null);
  const [units, setUnits] = useState<{ unitId: string; name: string }[]>([]);
  return (
    <ActionForm action={action} submitLabel="Save price" resetOnSuccess>
      <input type="hidden" name="customerId" value={customerId} />
      <input type="hidden" name="variantId" value={variantId ?? ""} />
      <div className="grid gap-2 sm:grid-cols-[1fr_120px_120px]">
        <Field label="Medicine"><Combobox value={variantId} search={(q) => searchVariants(q, "purchase")} onChange={async (v) => { setVariantId(v); if (v) { const d = await variantDetail(v, null); setUnits(d?.units ?? []); } }} /></Field>
        <Field label="Unit"><Select name="unitId" required>{units.map((u) => <option key={u.unitId} value={u.unitId}>{u.name}</option>)}</Select></Field>
        <Field label="Rate (Rs)"><Input name="rate" type="number" min="0" step="0.01" required /></Field>
      </div>
    </ActionForm>
  );
}
