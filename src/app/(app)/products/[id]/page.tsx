import Link from "next/link";
import { notFound } from "next/navigation";
import { and, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireUser } from "@/server/auth";
import { formatDate, todayPK } from "@/lib/dates";
import { isUuid } from "@/lib/paging";
import { Alert, Badge, Card, Money, PageHeader, Qty, StatusBadge, Table, Field, Input } from "@/components/ui";
import { ActionForm } from "@/components/client/forms";
import { ProductForm } from "../product-form";
import { VariantEditor } from "../variant-editor";
import { openingStockAction, updateProductAction } from "../actions";

export default async function ProductPage({ params }: { params: Promise<{ id: string }> }) {
  const s = await requireUser("products.view");
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const product = await db.query.products.findFirst({ where: and(eq(schema.products.id, id), eq(schema.products.organizationId, s.organizationId)) });
  if (!product) notFound();
  const canCost = s.permissions.has("costs.view");
  const manage = s.permissions.has("products.manage");
  const category = product.categoryId ? await db.query.categories.findFirst({ where: eq(schema.categories.id, product.categoryId) }) : null;
  const manufacturer = product.manufacturerId ? await db.query.manufacturers.findFirst({ where: eq(schema.manufacturers.id, product.manufacturerId) }) : null;
  const units = (await db.select().from(schema.units).where(and(eq(schema.units.organizationId, s.organizationId), eq(schema.units.active, true)))).map((u) => ({ id: u.id, name: u.name }));
  const variants = await db.select().from(schema.productVariants).where(eq(schema.productVariants.productId, id));
  const conv = variants.length ? await db.select().from(schema.variantUnits).where(sql`${schema.variantUnits.variantId} in ${variants.map((v) => v.id)}`) : [];
  const today = todayPK();
  const batches = variants.length ? await db.execute<{ id: string; variant_id: string; batch_no: string; expiry_date: string | null; received_qty: string; available_qty: string; unit_cost: string | null; sale_rate: string | null; status: string; supplier: string | null }>(sql`
    select b.id, b.variant_id, b.batch_no, b.expiry_date, b.received_qty, b.available_qty, b.unit_cost, b.sale_rate, b.status, sp.name supplier
    from batches b left join suppliers sp on sp.id=b.supplier_id where b.variant_id in ${variants.map((v) => v.id)} order by b.expiry_date nulls last`) : [];
  const unitName = (uid: string) => units.find((u) => u.id === uid)?.name ?? "";

  return (
    <div className="space-y-4">
      <PageHeader title={product.name} crumbs={[{ href: "/products", label: "Medicines" }, { label: product.code }]}
        description={<span className="flex flex-wrap items-center gap-2">{product.code}<StatusBadge status={product.status} />{product.requiresConfiguration && <Badge tone="warning">Requires configuration</Badge>}{product.isDemo && <Badge>Fictional demo product</Badge>}</span>}
        actions={manage && <VariantEditor productId={id} units={units} label="Add variant" />} />
      {product.requiresConfiguration && <Alert tone="warning" title="Configuration required">This medicine has a confirmed name only. Add a variant with its real packaging, base unit, conversions and default sale rate before buying or selling it. Nothing is invented automatically.</Alert>}

      <div className="grid gap-4 lg:grid-cols-[1fr_1.4fr]">
        <Card title="Details">
          {manage ? <ProductForm action={updateProductAction.bind(null, id)} isNew={false} values={{ name: product.name, categoryName: category?.name, manufacturerName: manufacturer?.name, brand: product.brand, description: product.description, status: product.status }} />
            : <p className="text-sm">{product.description}</p>}
        </Card>
        <Card title="Variants" padded={false}>
          {variants.length === 0 ? <p className="p-4 text-sm text-muted">No variants yet.</p> : (
            <Table>
              <thead><tr><th className="th">Variant / SKU</th><th className="th">Units</th><th className="th text-right">Sale rate</th>{canCost && <th className="th text-right">Purchase rate</th>}<th className="th text-right">Sellable</th><th className="th" /></tr></thead>
              <tbody>
                {variants.map((v) => {
                  const vc = conv.filter((c) => c.variantId === v.id);
                  const sellable = batches.filter((b) => b.variant_id === v.id && b.status === "active" && (!b.expiry_date || b.expiry_date >= today)).reduce((a, b) => a + Number(b.available_qty), 0);
                  return (
                    <tr key={v.id}>
                      <td className="td"><p className="font-medium">{v.name} {v.status !== "active" && <StatusBadge status={v.status} />}</p><p className="text-xs text-muted">{v.sku}{v.barcode ? ` · ${v.barcode}` : ""}{v.packagingSize ? ` · ${v.packagingSize}` : ""}</p></td>
                      <td className="td text-xs">{unitName(v.baseUnitId)} (base){vc.map((c) => <div key={c.id}>{unitName(c.unitId)} = {Number(c.factor)} × {unitName(v.baseUnitId)}</div>)}</td>
                      <td className="td text-right">{v.defaultSaleRate ? <Money value={v.defaultSaleRate} /> : <Badge tone="warning">not set</Badge>}{v.minimumSaleRate && <p className="text-[11px] text-muted">min {Number(v.minimumSaleRate)}</p>}</td>
                      {canCost && <td className="td text-right">{v.defaultPurchaseRate ? <Money value={v.defaultPurchaseRate} /> : "—"}</td>}
                      <td className="td text-right"><Qty value={sellable} />{v.reorderLevel && sellable <= Number(v.reorderLevel) && <Badge tone="warning" className="ml-1">reorder</Badge>}</td>
                      <td className="td text-right">{manage && <VariantEditor productId={id} units={units} label="Edit" initial={{ id: v.id, name: v.name, sku: v.sku, barcode: v.barcode ?? "", packagingSize: v.packagingSize ?? "", baseUnitId: v.baseUnitId, defaultPurchaseRate: v.defaultPurchaseRate ?? "", defaultSaleRate: v.defaultSaleRate ?? "", minimumSaleRate: v.minimumSaleRate ?? "", reorderLevel: v.reorderLevel ?? "", status: v.status, conversions: vc.map((c) => ({ unitId: c.unitId, factor: c.factor, forPurchase: c.forPurchase, forSale: c.forSale })) }} />}</td>
                    </tr>
                  );
                })}
              </tbody>
            </Table>
          )}
        </Card>
      </div>

      <Card title="Batches" padded={false}>
        {batches.length === 0 ? <p className="p-4 text-sm text-muted">No batches. Stock arrives through purchases or opening stock.</p> : (
          <Table>
            <thead><tr><th className="th">Batch</th><th className="th">Variant</th><th className="th">Supplier</th><th className="th">Expiry</th><th className="th text-right">Received</th><th className="th text-right">Available</th>{canCost && <th className="th text-right">Unit cost</th>}<th className="th text-right">Sale rate</th><th className="th">Status</th></tr></thead>
            <tbody>
              {batches.map((b) => {
                const expired = b.expiry_date && b.expiry_date < today;
                return (
                  <tr key={b.id}>
                    <td className="td"><Link href={`/inventory/batches/${b.id}`} className="link">{b.batch_no}</Link></td>
                    <td className="td">{variants.find((v) => v.id === b.variant_id)?.name}</td><td className="td">{b.supplier ?? "—"}</td>
                    <td className="td num">{b.expiry_date ? formatDate(b.expiry_date) : "—"} {expired && <Badge tone="danger">expired</Badge>}</td>
                    <td className="td text-right"><Qty value={b.received_qty} /></td><td className="td text-right font-semibold"><Qty value={b.available_qty} /></td>
                    {canCost && <td className="td text-right">{b.unit_cost ? <Money value={b.unit_cost} /> : <Badge tone="warning">unknown</Badge>}</td>}
                    <td className="td text-right">{b.sale_rate ? <Money value={b.sale_rate} /> : "—"}</td><td className="td"><StatusBadge status={b.status} /></td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        )}
      </Card>

      {s.permissions.has("inventory.adjust") && variants.length > 0 && (
        <Card title="Record opening stock">
          <p className="mb-3 text-sm text-muted">For stock already on the shelf before using this system. Posts to inventory against Opening Balance Equity at its actual known cost. Leave cost blank if unknown — it is flagged provisional and never invented.</p>
          <ActionForm action={openingStockAction} submitLabel="Record opening stock" resetOnSuccess>
            <div className="grid gap-3 md:grid-cols-4">
              <Field label="Variant" required><select name="variantId" className="input" required>{variants.map((v) => <option key={v.id} value={v.id}>{v.name} ({unitName(v.baseUnitId)})</option>)}</select></Field>
              <Field label="Batch number" required><Input name="batchNo" required /></Field>
              <Field label="Quantity (base unit)" required><Input name="quantity" type="number" min="0.001" step="any" required /></Field>
              <Field label="Unit cost (Rs)"><Input name="unitCost" type="number" min="0" step="0.0001" /></Field>
              <Field label="Expiry date"><Input name="expiryDate" type="date" min={today} /></Field>
              <Field label="Mfg date"><Input name="mfgDate" type="date" max={today} /></Field>
              <Field label="Sale rate (Rs)"><Input name="saleRate" type="number" min="0" step="0.01" /></Field>
              <Field label="As of date" required><Input name="date" type="date" defaultValue={today} max={today} required /></Field>
            </div>
          </ActionForm>
        </Card>
      )}
    </div>
  );
}
