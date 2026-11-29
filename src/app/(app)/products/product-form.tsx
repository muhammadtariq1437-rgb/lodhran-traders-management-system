"use client";
import { ActionForm } from "@/components/client/forms";
import { Field, Input, Select, Textarea } from "@/components/ui";
import type { ActionResult } from "@/lib/errors";

export function ProductForm({ action, values, isNew }: { action: (fd: FormData) => Promise<ActionResult<unknown>>; values?: { name: string; categoryName?: string | null; manufacturerName?: string | null; brand?: string | null; description?: string | null; status: string }; isNew: boolean }) {
  return (
    <ActionForm action={action} submitLabel={isNew ? "Create medicine" : "Save"} redirectTo={isNew ? (d) => `/products/${(d as { id: string }).id}` : undefined}>
      <div className="grid gap-3 md:grid-cols-2">
        <Field label="Medicine name" required><Input name="name" defaultValue={values?.name} required /></Field>
        <Field label="Category"><Input name="categoryName" defaultValue={values?.categoryName ?? ""} placeholder="e.g. Vitamins" /></Field>
        <Field label="Manufacturer"><Input name="manufacturerName" defaultValue={values?.manufacturerName ?? ""} /></Field>
        <Field label="Brand"><Input name="brand" defaultValue={values?.brand ?? ""} /></Field>
        <Field label="Status"><Select name="status" defaultValue={values?.status ?? "active"}><option value="active">Active</option><option value="inactive">Inactive</option></Select></Field>
        <Field label="Description" className="md:col-span-2"><Textarea name="description" defaultValue={values?.description ?? ""} /></Field>
      </div>
    </ActionForm>
  );
}
