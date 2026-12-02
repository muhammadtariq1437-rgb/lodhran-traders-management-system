/**
 * Lodhran Traders — normalized relational schema.
 *
 * Conventions
 * - Money: numeric(16,2). Quantities: numeric(16,3) in the variant's BASE unit unless stated.
 * - Unit costs/rates: numeric(16,4) so batch cost snapshots are not rounded away.
 * - Every business table carries organization_id (and branch_id where stock/cash is located).
 * - Posted transactions are never hard-deleted; they move through status values and reversals.
 * - batches.available_qty and number_sequences are the only maintained redundant values; both are
 *   updated inside the same DB transaction as their source rows and are reconciled by reports.
 */
import { sql } from "drizzle-orm";
import {
  pgTable, uuid, text, varchar, timestamp, boolean, numeric, integer, jsonb, date, index,
  uniqueIndex, primaryKey, customType, bigserial, check,
} from "drizzle-orm/pg-core";

const money = (name: string) => numeric(name, { precision: 16, scale: 2 });
const qty = (name: string) => numeric(name, { precision: 16, scale: 3 });
const rate = (name: string) => numeric(name, { precision: 16, scale: 4 });
const bytea = customType<{ data: Buffer }>({ dataType: () => "bytea" });
const id = () => uuid("id").primaryKey().defaultRandom();
const orgId = () => uuid("organization_id").notNull().references(() => organizations.id);
const branchId = () => uuid("branch_id").notNull().references(() => branches.id);
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const updatedAt = () => timestamp("updated_at", { withTimezone: true }).notNull().defaultNow();
const createdBy = () => uuid("created_by").references(() => users.id);

// ───────────────────────────── Organization / access ─────────────────────────────
export const organizations = pgTable("organizations", {
  id: id(),
  name: text("name").notNull(),
  // true for the first client (Lodhran Traders): keeps the built-in logo and stamp files when none is uploaded.
  legacyBrand: boolean("legacy_brand").notNull().default(false),
  createdAt: createdAt(),
});

// ───────────────────────────── SaaS: platform owner, subscriptions, branding ─────────────────────────────
/** People who run the SaaS (not users of any business). Separate table, separate cookie. */
export const platformAdmins = pgTable("platform_admins", {
  id: id(),
  username: text("username").notNull(),
  name: text("name").notNull(),
  passwordHash: text("password_hash").notNull(),
  active: boolean("active").notNull().default(true),
  lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("platform_admins_username").on(sql`lower(${t.username})`)]);

export const platformSessions = pgTable("platform_sessions", {
  id: id(),
  adminId: uuid("admin_id").notNull().references(() => platformAdmins.id),
  tokenHash: text("token_hash").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("platform_sessions_token").on(t.tokenHash)]);

/** One row per business: what it pays and until when. paid_until null = never expires. */
export const subscriptions = pgTable("subscriptions", {
  organizationId: uuid("organization_id").primaryKey().references(() => organizations.id),
  plan: text("plan").notNull().default("basic"), // trial | basic | business | lifetime | founder
  billing: text("billing").notNull().default("monthly"), // monthly | yearly | one_time | free
  price: money("price").notNull().default("0"),
  status: text("status").notNull().default("active"), // active | suspended
  paidUntil: date("paid_until"),
  graceDays: integer("grace_days").notNull().default(7),
  contactPhone: text("contact_phone"),
  notes: text("notes"),
  updatedAt: updatedAt(),
});

export const subscriptionPayments = pgTable("subscription_payments", {
  id: id(),
  organizationId: orgId(),
  amount: money("amount").notNull(),
  paidOn: date("paid_on").notNull(),
  method: text("method").notNull(), // jazzcash | easypaisa | bank | cash
  reference: text("reference"),
  coversUntil: date("covers_until"),
  note: text("note"),
  recordedBy: text("recorded_by"),
  createdAt: createdAt(),
}, (t) => [index("subscription_payments_org").on(t.organizationId, t.paidOn), check("subscription_payments_amount_pos", sql`${t.amount} > 0`)]);

/** Each business's own logo and stamp (printed on bills). */
export const orgAssets = pgTable("org_assets", {
  organizationId: orgId(),
  kind: varchar("kind", { length: 10 }).notNull(), // logo | stamp
  mime: varchar("mime", { length: 40 }).notNull(),
  data: bytea("data").notNull(),
  updatedAt: updatedAt(),
}, (t) => [primaryKey({ columns: [t.organizationId, t.kind] })]);

export const branches = pgTable("branches", {
  id: id(),
  organizationId: orgId(),
  name: text("name").notNull(),
  code: varchar("code", { length: 20 }).notNull(),
  isDefault: boolean("is_default").notNull().default(false),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("branches_org_code").on(t.organizationId, t.code)]);

export const roles = pgTable("roles", {
  id: id(),
  organizationId: orgId(),
  key: varchar("key", { length: 40 }).notNull(),
  name: text("name").notNull(),
  description: text("description"),
  permissions: jsonb("permissions").$type<string[]>().notNull().default([]),
  isSystem: boolean("is_system").notNull().default(false),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [uniqueIndex("roles_org_key").on(t.organizationId, t.key)]);

export const users = pgTable("users", {
  id: id(),
  organizationId: orgId(),
  branchId: uuid("branch_id").references(() => branches.id),
  name: text("name").notNull(),
  username: varchar("username", { length: 60 }).notNull(),
  email: text("email"),
  passwordHash: text("password_hash").notNull(),
  roleId: uuid("role_id").notNull().references(() => roles.id),
  active: boolean("active").notNull().default(true),
  mustChangePassword: boolean("must_change_password").notNull().default(false),
  failedLogins: integer("failed_logins").notNull().default(0),
  lockedUntil: timestamp("locked_until", { withTimezone: true }),
  lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [uniqueIndex("users_username").on(sql`lower(${t.username})`)]);

export const sessions = pgTable("sessions", {
  id: id(),
  userId: uuid("user_id").notNull().references(() => users.id),
  tokenHash: text("token_hash").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  ip: text("ip"),
  userAgent: text("user_agent"),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("sessions_token").on(t.tokenHash), index("sessions_user").on(t.userId)]);

export const loginAttempts = pgTable("login_attempts", {
  id: id(),
  key: text("key").notNull(),
  success: boolean("success").notNull(),
  createdAt: createdAt(),
}, (t) => [index("login_attempts_key").on(t.key, t.createdAt)]);

export const settings = pgTable("settings", {
  organizationId: uuid("organization_id").primaryKey().references(() => organizations.id),
  data: jsonb("data").notNull(),
  updatedAt: updatedAt(),
});

export const numberSequences = pgTable("number_sequences", {
  organizationId: orgId(),
  key: varchar("key", { length: 40 }).notNull(),
  nextValue: integer("next_value").notNull().default(1),
}, (t) => [primaryKey({ columns: [t.organizationId, t.key] })]);

export const auditLogs = pgTable("audit_logs", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  organizationId: uuid("organization_id").references(() => organizations.id),
  userId: uuid("user_id").references(() => users.id),
  action: varchar("action", { length: 60 }).notNull(),
  entity: varchar("entity", { length: 60 }).notNull(),
  entityId: text("entity_id"),
  reference: text("reference"),
  reason: text("reason"),
  oldValues: jsonb("old_values"),
  newValues: jsonb("new_values"),
  ip: text("ip"),
  createdAt: createdAt(),
}, (t) => [index("audit_org_created").on(t.organizationId, t.createdAt), index("audit_entity").on(t.entity, t.entityId)]);

export const notifications = pgTable("notifications", {
  id: id(),
  organizationId: orgId(),
  userId: uuid("user_id").references(() => users.id),
  kind: varchar("kind", { length: 40 }).notNull(),
  title: text("title").notNull(),
  body: text("body"),
  link: text("link"),
  readAt: timestamp("read_at", { withTimezone: true }),
  createdAt: createdAt(),
}, (t) => [index("notifications_org").on(t.organizationId, t.createdAt)]);

export const attachments = pgTable("attachments", {
  id: id(),
  organizationId: orgId(),
  fileName: text("file_name").notNull(),
  mimeType: varchar("mime_type", { length: 100 }).notNull(),
  sizeBytes: integer("size_bytes").notNull(),
  data: bytea("data").notNull(),
  createdBy: createdBy(),
  createdAt: createdAt(),
});

// ───────────────────────────── Catalogue ─────────────────────────────
export const units = pgTable("units", {
  id: id(),
  organizationId: orgId(),
  code: varchar("code", { length: 20 }).notNull(),
  name: text("name").notNull(),
  allowsFraction: boolean("allows_fraction").notNull().default(false),
  active: boolean("active").notNull().default(true),
}, (t) => [uniqueIndex("units_org_code").on(t.organizationId, t.code)]);

export const categories = pgTable("categories", {
  id: id(),
  organizationId: orgId(),
  name: text("name").notNull(),
}, (t) => [uniqueIndex("categories_org_name").on(t.organizationId, t.name)]);

export const manufacturers = pgTable("manufacturers", {
  id: id(),
  organizationId: orgId(),
  name: text("name").notNull(),
}, (t) => [uniqueIndex("manufacturers_org_name").on(t.organizationId, t.name)]);

export const products = pgTable("products", {
  id: id(),
  organizationId: orgId(),
  code: varchar("code", { length: 30 }).notNull(),
  name: text("name").notNull(),
  categoryId: uuid("category_id").references(() => categories.id),
  manufacturerId: uuid("manufacturer_id").references(() => manufacturers.id),
  brand: text("brand"),
  description: text("description"),
  status: varchar("status", { length: 20 }).notNull().default("active"), // active | inactive
  requiresConfiguration: boolean("requires_configuration").notNull().default(false),
  isDemo: boolean("is_demo").notNull().default(false),
  createdBy: createdBy(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  uniqueIndex("products_org_code").on(t.organizationId, t.code),
  uniqueIndex("products_org_name").on(t.organizationId, sql`lower(${t.name})`),
]);

export const productVariants = pgTable("product_variants", {
  id: id(),
  organizationId: orgId(),
  productId: uuid("product_id").notNull().references(() => products.id),
  sku: varchar("sku", { length: 40 }).notNull(),
  barcode: varchar("barcode", { length: 60 }),
  name: text("name").notNull(), // e.g. "Default" or "1 L bottle"
  packagingSize: text("packaging_size"),
  baseUnitId: uuid("base_unit_id").notNull().references(() => units.id),
  defaultPurchaseRate: rate("default_purchase_rate"),
  defaultSaleRate: rate("default_sale_rate"),
  minimumSaleRate: rate("minimum_sale_rate"),
  reorderLevel: qty("reorder_level"),
  status: varchar("status", { length: 20 }).notNull().default("active"),
  isDemo: boolean("is_demo").notNull().default(false),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  uniqueIndex("variants_org_sku").on(t.organizationId, t.sku),
  uniqueIndex("variants_org_barcode").on(t.organizationId, t.barcode).where(sql`${t.barcode} is not null`),
  index("variants_product").on(t.productId),
]);

/** Conversion: 1 <unit> = factor × base unit. The base unit itself always has factor 1. */
export const variantUnits = pgTable("variant_units", {
  id: id(),
  variantId: uuid("variant_id").notNull().references(() => productVariants.id),
  unitId: uuid("unit_id").notNull().references(() => units.id),
  factor: numeric("factor", { precision: 16, scale: 4 }).notNull(),
  forPurchase: boolean("for_purchase").notNull().default(true),
  forSale: boolean("for_sale").notNull().default(true),
}, (t) => [uniqueIndex("variant_units_unique").on(t.variantId, t.unitId), check("variant_units_factor_pos", sql`${t.factor} > 0`)]);

// ───────────────────────────── Parties ─────────────────────────────
const partyColumns = {
  id: id(),
  organizationId: orgId(),
  code: varchar("code", { length: 30 }).notNull(),
  name: text("name").notNull(),
  contactPerson: text("contact_person"),
  phone: varchar("phone", { length: 30 }),
  phone2: varchar("phone2", { length: 30 }),
  whatsapp: varchar("whatsapp", { length: 30 }),
  email: text("email"),
  address: text("address"),
  city: text("city"),
  paymentTermsDays: integer("payment_terms_days"),
  notes: text("notes"),
  status: varchar("status", { length: 20 }).notNull().default("active"),
  isDemo: boolean("is_demo").notNull().default(false),
  createdBy: createdBy(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
};

export const customers = pgTable("customers", {
  ...partyColumns,
  farmName: text("farm_name"),
  creditLimit: money("credit_limit"),
  isWalkIn: boolean("is_walk_in").notNull().default(false),
}, (t) => [uniqueIndex("customers_org_code").on(t.organizationId, t.code), index("customers_org_name").on(t.organizationId, t.name)]);

export const suppliers = pgTable("suppliers", {
  ...partyColumns,
}, (t) => [uniqueIndex("suppliers_org_code").on(t.organizationId, t.code), index("suppliers_org_name").on(t.organizationId, t.name)]);

export const customerPrices = pgTable("customer_prices", {
  id: id(),
  organizationId: orgId(),
  customerId: uuid("customer_id").notNull().references(() => customers.id),
  variantId: uuid("variant_id").notNull().references(() => productVariants.id),
  unitId: uuid("unit_id").notNull().references(() => units.id),
  rate: rate("rate").notNull(),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("customer_prices_unique").on(t.customerId, t.variantId, t.unitId)]);

/** Opening balances: one traceable record per party/account, posted to the journal against Opening Equity. */
export const openingBalances = pgTable("opening_balances", {
  id: id(),
  organizationId: orgId(),
  entityType: varchar("entity_type", { length: 20 }).notNull(), // customer | supplier | money_account
  entityId: uuid("entity_id").notNull(),
  date: date("date").notNull(),
  amount: money("amount").notNull(), // positive = receivable (customer) / payable (supplier) / cash on hand
  direction: varchar("direction", { length: 20 }).notNull(), // receivable | advance | payable | balance
  journalEntryId: uuid("journal_entry_id"),
  status: varchar("status", { length: 20 }).notNull().default("posted"),
  notes: text("notes"),
  createdBy: createdBy(),
  createdAt: createdAt(),
}, (t) => [index("opening_entity").on(t.entityType, t.entityId)]);

// ───────────────────────────── Chart of accounts / journal ─────────────────────────────
export const ledgerAccounts = pgTable("ledger_accounts", {
  id: id(),
  organizationId: orgId(),
  code: varchar("code", { length: 20 }).notNull(),
  name: text("name").notNull(),
  type: varchar("type", { length: 20 }).notNull(), // asset | liability | equity | income | expense
  systemKey: varchar("system_key", { length: 40 }),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: createdAt(),
}, (t) => [
  uniqueIndex("ledger_accounts_org_code").on(t.organizationId, t.code),
  uniqueIndex("ledger_accounts_org_key").on(t.organizationId, t.systemKey).where(sql`${t.systemKey} is not null`),
]);

export const journalEntries = pgTable("journal_entries", {
  id: id(),
  organizationId: orgId(),
  branchId: branchId(),
  number: varchar("number", { length: 30 }).notNull(),
  date: date("date").notNull(),
  sourceType: varchar("source_type", { length: 40 }).notNull(),
  sourceId: uuid("source_id"),
  memo: text("memo"),
  reversalOfId: uuid("reversal_of_id"),
  isReversed: boolean("is_reversed").notNull().default(false),
  createdBy: createdBy(),
  createdAt: createdAt(),
}, (t) => [
  uniqueIndex("journal_org_number").on(t.organizationId, t.number),
  index("journal_source").on(t.sourceType, t.sourceId),
  index("journal_org_date").on(t.organizationId, t.date),
]);

export const journalLines = pgTable("journal_lines", {
  id: id(),
  entryId: uuid("entry_id").notNull().references(() => journalEntries.id),
  organizationId: orgId(),
  accountId: uuid("account_id").notNull().references(() => ledgerAccounts.id),
  debit: money("debit").notNull().default("0"),
  credit: money("credit").notNull().default("0"),
  partyType: varchar("party_type", { length: 20 }), // customer | supplier
  partyId: uuid("party_id"),
  moneyAccountId: uuid("money_account_id"),
  memo: text("memo"),
}, (t) => [
  index("journal_lines_entry").on(t.entryId),
  index("journal_lines_account").on(t.accountId),
  index("journal_lines_party").on(t.partyType, t.partyId),
  check("journal_lines_nonneg", sql`${t.debit} >= 0 and ${t.credit} >= 0 and not (${t.debit} > 0 and ${t.credit} > 0)`),
]);

// ───────────────────────────── Cash / bank ─────────────────────────────
export const moneyAccounts = pgTable("money_accounts", {
  id: id(),
  organizationId: orgId(),
  branchId: branchId(),
  name: text("name").notNull(),
  type: varchar("type", { length: 20 }).notNull(), // cash | petty_cash | bank | wallet
  bankName: text("bank_name"),
  maskedIdentifier: varchar("masked_identifier", { length: 30 }),
  ledgerAccountId: uuid("ledger_account_id").notNull().references(() => ledgerAccounts.id),
  allowNegative: boolean("allow_negative").notNull().default(false),
  status: varchar("status", { length: 20 }).notNull().default("active"),
  isDefaultCash: boolean("is_default_cash").notNull().default(false),
  notes: text("notes"),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("money_accounts_org_name").on(t.organizationId, t.name)]);

export const paymentMethods = pgTable("payment_methods", {
  id: id(),
  organizationId: orgId(),
  code: varchar("code", { length: 30 }).notNull(),
  name: text("name").notNull(),
  active: boolean("active").notNull().default(true),
}, (t) => [uniqueIndex("payment_methods_org_code").on(t.organizationId, t.code)]);

// ───────────────────────────── Inventory ─────────────────────────────
export const batches = pgTable("batches", {
  id: id(),
  organizationId: orgId(),
  branchId: branchId(),
  variantId: uuid("variant_id").notNull().references(() => productVariants.id),
  batchNo: varchar("batch_no", { length: 60 }).notNull(),
  supplierId: uuid("supplier_id").references(() => suppliers.id),
  purchaseId: uuid("purchase_id"),
  purchaseLineId: uuid("purchase_line_id"),
  receivedDate: date("received_date").notNull(),
  mfgDate: date("mfg_date"),
  expiryDate: date("expiry_date"),
  receivedQty: qty("received_qty").notNull(),
  availableQty: qty("available_qty").notNull(),
  unitCost: rate("unit_cost"), // per base unit, null = unknown (provisional)
  saleRate: rate("sale_rate"),
  location: text("location"),
  status: varchar("status", { length: 20 }).notNull().default("active"), // active | quarantined | disposed | returned
  costProvisional: boolean("cost_provisional").notNull().default(false),
  notes: text("notes"),
  isDemo: boolean("is_demo").notNull().default(false),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  uniqueIndex("batches_variant_no").on(t.organizationId, t.branchId, t.variantId, t.batchNo),
  index("batches_variant").on(t.variantId),
  index("batches_expiry").on(t.organizationId, t.expiryDate),
]);

export const stockMovements = pgTable("stock_movements", {
  id: id(),
  organizationId: orgId(),
  branchId: branchId(),
  variantId: uuid("variant_id").notNull().references(() => productVariants.id),
  batchId: uuid("batch_id").references(() => batches.id),
  date: date("date").notNull(),
  type: varchar("type", { length: 30 }).notNull(),
  // opening | purchase | purchase_return | sale | sale_return | adjustment_in | adjustment_out | damage | expiry |
  // quarantine | release | disposal | reversal | reconciliation
  quantity: qty("quantity").notNull(), // signed, base units
  unitCost: rate("unit_cost"),
  value: money("value"),
  costProvisional: boolean("cost_provisional").notNull().default(false),
  sourceType: varchar("source_type", { length: 40 }).notNull(),
  sourceId: uuid("source_id"),
  sourceLineId: uuid("source_line_id"),
  reason: text("reason"),
  createdBy: createdBy(),
  createdAt: createdAt(),
}, (t) => [
  index("movements_variant").on(t.variantId, t.date),
  index("movements_batch").on(t.batchId),
  index("movements_source").on(t.sourceType, t.sourceId),
]);

export const stockAdjustments = pgTable("stock_adjustments", {
  id: id(),
  organizationId: orgId(),
  branchId: branchId(),
  number: varchar("number", { length: 30 }).notNull(),
  date: date("date").notNull(),
  type: varchar("type", { length: 30 }).notNull(), // increase | decrease | damage | expiry | quarantine | release | disposal | opening
  reason: text("reason").notNull(),
  notes: text("notes"),
  totalValue: money("total_value").notNull().default("0"),
  status: varchar("status", { length: 20 }).notNull().default("posted"),
  journalEntryId: uuid("journal_entry_id"),
  createdBy: createdBy(),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("adjustments_org_number").on(t.organizationId, t.number)]);

export const stockAdjustmentLines = pgTable("stock_adjustment_lines", {
  id: id(),
  adjustmentId: uuid("adjustment_id").notNull().references(() => stockAdjustments.id),
  variantId: uuid("variant_id").notNull().references(() => productVariants.id),
  batchId: uuid("batch_id").references(() => batches.id),
  quantity: qty("quantity").notNull(), // signed base units
  unitCost: rate("unit_cost"),
  value: money("value").notNull().default("0"),
});

/** Insufficient-stock overrides and provisional costs that still need reconciliation. */
export const stockExceptions = pgTable("stock_exceptions", {
  id: id(),
  organizationId: orgId(),
  branchId: branchId(),
  variantId: uuid("variant_id").notNull().references(() => productVariants.id),
  batchId: uuid("batch_id").references(() => batches.id),
  saleId: uuid("sale_id"),
  saleLineId: uuid("sale_line_id"),
  allocationId: uuid("allocation_id"),
  quantity: qty("quantity").notNull(), // base units sold without stock
  unitCost: rate("unit_cost"), // known cost if the batch had one; null = provisional
  reason: text("reason").notNull(),
  status: varchar("status", { length: 20 }).notNull().default("open"), // open | reconciled
  approvedBy: uuid("approved_by").references(() => users.id),
  reconciledBy: uuid("reconciled_by").references(() => users.id),
  reconciledAt: timestamp("reconciled_at", { withTimezone: true }),
  reconciliationNotes: text("reconciliation_notes"),
  createdAt: createdAt(),
}, (t) => [index("exceptions_status").on(t.organizationId, t.status)]);

// ───────────────────────────── Purchases ─────────────────────────────
export const purchases = pgTable("purchases", {
  id: id(),
  organizationId: orgId(),
  branchId: branchId(),
  number: varchar("number", { length: 30 }).notNull(),
  supplierId: uuid("supplier_id").notNull().references(() => suppliers.id),
  date: date("date").notNull(),
  supplierInvoiceNo: text("supplier_invoice_no"),
  paymentType: varchar("payment_type", { length: 20 }).notNull(), // cash | credit | partial
  subtotal: money("subtotal").notNull(),
  lineDiscountTotal: money("line_discount_total").notNull().default("0"),
  invoiceDiscount: money("invoice_discount").notNull().default("0"),
  tax: money("tax").notNull().default("0"),
  freight: money("freight").notNull().default("0"),
  freightTreatment: varchar("freight_treatment", { length: 20 }).notNull().default("capitalize"), // capitalize | expense
  freightOnSupplierBill: boolean("freight_on_supplier_bill").notNull().default(false),
  freightAccountId: uuid("freight_account_id").references(() => moneyAccounts.id),
  total: money("total").notNull(), // amount payable to supplier
  paid: money("paid").notNull().default("0"),
  moneyAccountId: uuid("money_account_id").references(() => moneyAccounts.id),
  notes: text("notes"),
  status: varchar("status", { length: 20 }).notNull().default("posted"), // posted | voided | corrected
  correctsId: uuid("corrects_id"),
  correctionReason: text("correction_reason"),
  journalEntryId: uuid("journal_entry_id"),
  idempotencyKey: varchar("idempotency_key", { length: 80 }),
  isDemo: boolean("is_demo").notNull().default(false),
  createdBy: createdBy(),
  createdAt: createdAt(),
}, (t) => [
  uniqueIndex("purchases_org_number").on(t.organizationId, t.number),
  uniqueIndex("purchases_idem").on(t.organizationId, t.idempotencyKey).where(sql`${t.idempotencyKey} is not null`),
  index("purchases_supplier").on(t.supplierId, t.date),
  index("purchases_org_date").on(t.organizationId, t.date),
]);

export const purchaseLines = pgTable("purchase_lines", {
  id: id(),
  purchaseId: uuid("purchase_id").notNull().references(() => purchases.id),
  lineNo: integer("line_no").notNull(),
  variantId: uuid("variant_id").notNull().references(() => productVariants.id),
  batchId: uuid("batch_id").references(() => batches.id),
  batchNo: varchar("batch_no", { length: 60 }).notNull(),
  mfgDate: date("mfg_date"),
  expiryDate: date("expiry_date"),
  unitId: uuid("unit_id").notNull().references(() => units.id),
  factor: numeric("factor", { precision: 16, scale: 4 }).notNull(),
  quantity: qty("quantity").notNull(),
  baseQuantity: qty("base_quantity").notNull(),
  rate: rate("rate").notNull(),
  gross: money("gross").notNull(),
  discount: money("discount").notNull().default("0"),
  net: money("net").notNull(),
  allocatedInvoiceDiscount: money("allocated_invoice_discount").notNull().default("0"),
  allocatedTax: money("allocated_tax").notNull().default("0"),
  allocatedFreight: money("allocated_freight").notNull().default("0"),
  landedCost: money("landed_cost").notNull(),
  unitCost: rate("unit_cost").notNull(), // landed cost per base unit
  saleRate: rate("sale_rate"),
  snapshot: jsonb("snapshot"),
});

export const purchaseReturns = pgTable("purchase_returns", {
  id: id(),
  organizationId: orgId(),
  branchId: branchId(),
  number: varchar("number", { length: 30 }).notNull(),
  purchaseId: uuid("purchase_id").notNull().references(() => purchases.id),
  supplierId: uuid("supplier_id").notNull().references(() => suppliers.id),
  date: date("date").notNull(),
  reason: text("reason").notNull(),
  total: money("total").notNull(),
  settlement: varchar("settlement", { length: 20 }).notNull(), // adjust_payable | refund
  refundAmount: money("refund_amount").notNull().default("0"),
  moneyAccountId: uuid("money_account_id").references(() => moneyAccounts.id),
  status: varchar("status", { length: 20 }).notNull().default("posted"),
  journalEntryId: uuid("journal_entry_id"),
  createdBy: createdBy(),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("purchase_returns_org_number").on(t.organizationId, t.number)]);

export const purchaseReturnLines = pgTable("purchase_return_lines", {
  id: id(),
  returnId: uuid("return_id").notNull().references(() => purchaseReturns.id),
  purchaseLineId: uuid("purchase_line_id").notNull().references(() => purchaseLines.id),
  batchId: uuid("batch_id").notNull().references(() => batches.id),
  variantId: uuid("variant_id").notNull().references(() => productVariants.id),
  baseQuantity: qty("base_quantity").notNull(),
  unitCost: rate("unit_cost").notNull(),
  amount: money("amount").notNull(),
});

// ───────────────────────────── Sales ─────────────────────────────
export const sales = pgTable("sales", {
  id: id(),
  organizationId: orgId(),
  branchId: branchId(),
  number: varchar("number", { length: 30 }).notNull(),
  customerId: uuid("customer_id").notNull().references(() => customers.id),
  date: date("date").notNull(),
  saleType: varchar("sale_type", { length: 20 }).notNull(), // cash | credit | partial
  subtotal: money("subtotal").notNull(), // sum of line net
  grossTotal: money("gross_total").notNull(), // sum of line gross
  lineDiscountTotal: money("line_discount_total").notNull().default("0"),
  invoiceDiscount: money("invoice_discount").notNull().default("0"),
  tax: money("tax").notNull().default("0"),
  roundingAdjustment: money("rounding_adjustment").notNull().default("0"),
  total: money("total").notNull(),
  paid: money("paid").notNull().default("0"),
  previousBalance: money("previous_balance").notNull().default("0"),
  invoiceBalance: money("invoice_balance").notNull(),
  grandBalance: money("grand_balance").notNull(),
  cogs: money("cogs").notNull().default("0"),
  hasProvisionalCost: boolean("has_provisional_cost").notNull().default(false),
  hasStockOverride: boolean("has_stock_override").notNull().default(false),
  moneyAccountId: uuid("money_account_id").references(() => moneyAccounts.id),
  paymentMethod: varchar("payment_method", { length: 30 }),
  receivedFrom: text("received_from"),
  narration: text("narration"),
  status: varchar("status", { length: 20 }).notNull().default("posted"), // posted | voided | corrected
  correctsId: uuid("corrects_id"),
  correctionReason: text("correction_reason"),
  snapshot: jsonb("snapshot"),
  journalEntryId: uuid("journal_entry_id"),
  idempotencyKey: varchar("idempotency_key", { length: 80 }),
  isDemo: boolean("is_demo").notNull().default(false),
  createdBy: createdBy(),
  createdAt: createdAt(),
}, (t) => [
  uniqueIndex("sales_org_number").on(t.organizationId, t.number),
  uniqueIndex("sales_idem").on(t.organizationId, t.idempotencyKey).where(sql`${t.idempotencyKey} is not null`),
  index("sales_customer").on(t.customerId, t.date),
  index("sales_org_date").on(t.organizationId, t.date),
]);

export const saleLines = pgTable("sale_lines", {
  id: id(),
  saleId: uuid("sale_id").notNull().references(() => sales.id),
  lineNo: integer("line_no").notNull(),
  variantId: uuid("variant_id").notNull().references(() => productVariants.id),
  unitId: uuid("unit_id").notNull().references(() => units.id),
  factor: numeric("factor", { precision: 16, scale: 4 }).notNull(),
  quantity: qty("quantity").notNull(),
  baseQuantity: qty("base_quantity").notNull(),
  rate: rate("rate").notNull(),
  priceSource: varchar("price_source", { length: 20 }).notNull(), // customer | default | override
  priceOverrideReason: text("price_override_reason"),
  gross: money("gross").notNull(),
  discount: money("discount").notNull().default("0"),
  net: money("net").notNull(),
  allocatedInvoiceDiscount: money("allocated_invoice_discount").notNull().default("0"),
  tax: money("tax").notNull().default("0"),
  cogs: money("cogs").notNull().default("0"),
  costProvisional: boolean("cost_provisional").notNull().default(false),
  snapshot: jsonb("snapshot"),
}, (t) => [index("sale_lines_sale").on(t.saleId), index("sale_lines_variant").on(t.variantId)]);

export const saleAllocations = pgTable("sale_allocations", {
  id: id(),
  saleLineId: uuid("sale_line_id").notNull().references(() => saleLines.id),
  batchId: uuid("batch_id").references(() => batches.id), // null only for override with no stock
  baseQuantity: qty("base_quantity").notNull(),
  unitCost: rate("unit_cost"),
  cost: money("cost").notNull().default("0"),
  costProvisional: boolean("cost_provisional").notNull().default(false),
  isOverride: boolean("is_override").notNull().default(false),
}, (t) => [index("sale_alloc_line").on(t.saleLineId), index("sale_alloc_batch").on(t.batchId)]);

export const saleReturns = pgTable("sale_returns", {
  id: id(),
  organizationId: orgId(),
  branchId: branchId(),
  number: varchar("number", { length: 30 }).notNull(),
  saleId: uuid("sale_id").notNull().references(() => sales.id),
  customerId: uuid("customer_id").notNull().references(() => customers.id),
  date: date("date").notNull(),
  reason: text("reason").notNull(),
  grossAmount: money("gross_amount").notNull(),
  discountAmount: money("discount_amount").notNull().default("0"),
  tax: money("tax").notNull().default("0"),
  total: money("total").notNull(),
  cogs: money("cogs").notNull().default("0"),
  settlement: varchar("settlement", { length: 20 }).notNull(), // adjust_balance | refund
  refundAmount: money("refund_amount").notNull().default("0"),
  moneyAccountId: uuid("money_account_id").references(() => moneyAccounts.id),
  status: varchar("status", { length: 20 }).notNull().default("posted"),
  journalEntryId: uuid("journal_entry_id"),
  createdBy: createdBy(),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("sale_returns_org_number").on(t.organizationId, t.number)]);

export const saleReturnLines = pgTable("sale_return_lines", {
  id: id(),
  returnId: uuid("return_id").notNull().references(() => saleReturns.id),
  saleLineId: uuid("sale_line_id").notNull().references(() => saleLines.id),
  allocationId: uuid("allocation_id").notNull().references(() => saleAllocations.id),
  batchId: uuid("batch_id").references(() => batches.id),
  variantId: uuid("variant_id").notNull().references(() => productVariants.id),
  baseQuantity: qty("base_quantity").notNull(),
  gross: money("gross").notNull(),
  discount: money("discount").notNull().default("0"),
  tax: money("tax").notNull().default("0"),
  amount: money("amount").notNull(),
  unitCost: rate("unit_cost"),
  cogs: money("cogs").notNull().default("0"),
  disposition: varchar("disposition", { length: 20 }).notNull(), // sellable | damaged | expired | quarantined
});

// ───────────────────────────── Payments / transfers / capital ─────────────────────────────
export const payments = pgTable("payments", {
  id: id(),
  organizationId: orgId(),
  branchId: branchId(),
  number: varchar("number", { length: 30 }).notNull(),
  kind: varchar("kind", { length: 30 }).notNull(), // receipt | supplier_payment | customer_refund | supplier_refund
  partyType: varchar("party_type", { length: 20 }).notNull(), // customer | supplier
  partyId: uuid("party_id").notNull(),
  date: date("date").notNull(),
  amount: money("amount").notNull(),
  method: varchar("method", { length: 30 }).notNull(),
  moneyAccountId: uuid("money_account_id").notNull().references(() => moneyAccounts.id),
  reference: text("reference"),
  narration: text("narration"),
  notes: text("notes"),
  sourceType: varchar("source_type", { length: 30 }), // sale | purchase | sale_return | purchase_return (immediate payments)
  sourceId: uuid("source_id"),
  status: varchar("status", { length: 20 }).notNull().default("posted"),
  journalEntryId: uuid("journal_entry_id"),
  idempotencyKey: varchar("idempotency_key", { length: 80 }),
  isDemo: boolean("is_demo").notNull().default(false),
  createdBy: createdBy(),
  createdAt: createdAt(),
}, (t) => [
  uniqueIndex("payments_org_number").on(t.organizationId, t.number),
  uniqueIndex("payments_idem").on(t.organizationId, t.idempotencyKey).where(sql`${t.idempotencyKey} is not null`),
  index("payments_party").on(t.partyType, t.partyId, t.date),
  check("payments_amount_pos", sql`${t.amount} > 0`),
]);

export const paymentAllocations = pgTable("payment_allocations", {
  id: id(),
  paymentId: uuid("payment_id").notNull().references(() => payments.id),
  documentType: varchar("document_type", { length: 20 }).notNull(), // sale | purchase
  documentId: uuid("document_id").notNull(),
  amount: money("amount").notNull(),
}, (t) => [index("payment_alloc_doc").on(t.documentType, t.documentId), check("payment_alloc_pos", sql`${t.amount} > 0`)]);

export const transfers = pgTable("transfers", {
  id: id(),
  organizationId: orgId(),
  branchId: branchId(),
  number: varchar("number", { length: 30 }).notNull(),
  date: date("date").notNull(),
  fromAccountId: uuid("from_account_id").notNull().references(() => moneyAccounts.id),
  toAccountId: uuid("to_account_id").notNull().references(() => moneyAccounts.id),
  amount: money("amount").notNull(),
  reference: text("reference"),
  notes: text("notes"),
  status: varchar("status", { length: 20 }).notNull().default("posted"),
  journalEntryId: uuid("journal_entry_id"),
  createdBy: createdBy(),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("transfers_org_number").on(t.organizationId, t.number), check("transfers_amount_pos", sql`${t.amount} > 0`)]);

export const equityTransactions = pgTable("equity_transactions", {
  id: id(),
  organizationId: orgId(),
  branchId: branchId(),
  number: varchar("number", { length: 30 }).notNull(),
  type: varchar("type", { length: 20 }).notNull(), // capital | drawing | adjustment_in | adjustment_out
  date: date("date").notNull(),
  moneyAccountId: uuid("money_account_id").notNull().references(() => moneyAccounts.id),
  amount: money("amount").notNull(),
  reason: text("reason"),
  notes: text("notes"),
  status: varchar("status", { length: 20 }).notNull().default("posted"),
  journalEntryId: uuid("journal_entry_id"),
  createdBy: createdBy(),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("equity_org_number").on(t.organizationId, t.number), check("equity_amount_pos", sql`${t.amount} > 0`)]);

// ───────────────────────────── Expenses ─────────────────────────────
export const expenseCategories = pgTable("expense_categories", {
  id: id(),
  organizationId: orgId(),
  name: text("name").notNull(),
  ledgerAccountId: uuid("ledger_account_id").notNull().references(() => ledgerAccounts.id),
  isFreight: boolean("is_freight").notNull().default(false),
  active: boolean("active").notNull().default(true),
}, (t) => [uniqueIndex("expense_categories_org_name").on(t.organizationId, t.name)]);

export const expenses = pgTable("expenses", {
  id: id(),
  organizationId: orgId(),
  branchId: branchId(),
  number: varchar("number", { length: 30 }).notNull(),
  date: date("date").notNull(),
  categoryId: uuid("category_id").notNull().references(() => expenseCategories.id),
  description: text("description").notNull(),
  amount: money("amount").notNull(),
  moneyAccountId: uuid("money_account_id").notNull().references(() => moneyAccounts.id),
  method: varchar("method", { length: 30 }).notNull(),
  payee: text("payee"),
  narration: text("narration"),
  notes: text("notes"),
  attachmentId: uuid("attachment_id").references(() => attachments.id),
  purchaseId: uuid("purchase_id"), // freight expensed from a purchase
  status: varchar("status", { length: 20 }).notNull().default("posted"),
  correctsId: uuid("corrects_id"),
  correctionReason: text("correction_reason"),
  journalEntryId: uuid("journal_entry_id"),
  isDemo: boolean("is_demo").notNull().default(false),
  createdBy: createdBy(),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("expenses_org_number").on(t.organizationId, t.number), index("expenses_org_date").on(t.organizationId, t.date), check("expenses_amount_pos", sql`${t.amount} > 0`)]);

// ───────────────────────────── Revisions / imports ─────────────────────────────
export const documentRevisions = pgTable("document_revisions", {
  id: id(),
  organizationId: orgId(),
  documentType: varchar("document_type", { length: 30 }).notNull(),
  originalId: uuid("original_id").notNull(),
  replacementId: uuid("replacement_id"),
  action: varchar("action", { length: 20 }).notNull(), // void | correct
  reason: text("reason").notNull(),
  impact: jsonb("impact"),
  createdBy: createdBy(),
  createdAt: createdAt(),
}, (t) => [index("revisions_original").on(t.documentType, t.originalId)]);

export const importJobs = pgTable("import_jobs", {
  id: id(),
  organizationId: orgId(),
  kind: varchar("kind", { length: 30 }).notNull(),
  fileName: text("file_name").notNull(),
  status: varchar("status", { length: 20 }).notNull(), // previewed | committed | failed
  totalRows: integer("total_rows").notNull().default(0),
  validRows: integer("valid_rows").notNull().default(0),
  invalidRows: integer("invalid_rows").notNull().default(0),
  duplicateRows: integer("duplicate_rows").notNull().default(0),
  payload: jsonb("payload"),
  createdBy: createdBy(),
  createdAt: createdAt(),
  committedAt: timestamp("committed_at", { withTimezone: true }),
});

export const importErrors = pgTable("import_errors", {
  id: id(),
  jobId: uuid("job_id").notNull().references(() => importJobs.id),
  rowNumber: integer("row_number").notNull(),
  field: text("field"),
  message: text("message").notNull(),
  isDuplicate: boolean("is_duplicate").notNull().default(false),
});
