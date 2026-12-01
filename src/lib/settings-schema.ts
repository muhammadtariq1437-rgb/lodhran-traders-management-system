import { z } from "zod";

export const settingsSchema = z.object({
  business: z.object({
    name: z.string().min(1).default("Lodhran Traders"),
    representative: z.string().default("Dr M Faheem"),
    phones: z.array(z.string()).default(["0304-4294952", "0340-8883009"]),
    email: z.string().default(""),
    address: z.string().default(""), // unknown until supplied by the client
    tagline: z.string().default("Dealers in All Kinds of Poultry Medicines"),
    footer: z.string().default("Thank you for your business."),
    currency: z.string().default("PKR"),
    timeZone: z.string().default("Asia/Karachi"),
    dateFormat: z.enum(["dd-MM-yyyy", "dd/MM/yyyy", "yyyy-MM-dd"]).default("dd-MM-yyyy"),
  }).prefault({}),
  documents: z.object({
    prefixes: z.object({
      sale: z.string().default("INV-"),
      saleReturn: z.string().default("SR-"),
      purchase: z.string().default("PUR-"),
      purchaseReturn: z.string().default("PR-"),
      receipt: z.string().default("RCV-"),
      payment: z.string().default("PAY-"),
      refund: z.string().default("RF-"),
      expense: z.string().default("EXP-"),
      transfer: z.string().default("TRF-"),
      equity: z.string().default("CAP-"),
      adjustment: z.string().default("ADJ-"),
      journal: z.string().default("JV-"),
      customer: z.string().default("C-"),
      supplier: z.string().default("S-"),
      product: z.string().default("P-"),
    }).prefault({}),
    numberPadding: z.number().int().min(3).max(8).default(5),
    paperSize: z.enum(["A4", "A5"]).default("A4"),
    showStamp: z.boolean().default(false),
    showBatchOnInvoice: z.boolean().default(true),
    invoiceNotes: z.string().default(""),
    terms: z.string().default("Goods once sold are subject to the shop's return policy."),
  }).prefault({}),
  tax: z.object({
    enabled: z.boolean().default(false),
    label: z.string().default("Tax"),
    defaultRatePercent: z.number().min(0).max(100).default(0), // no rate is assumed; owner must configure
  }).prefault({}),
  inventory: z.object({
    expiryWarningDays: z.array(z.number().int().positive()).default([30, 60, 90]),
    defaultReorderLevel: z.number().min(0).default(0),
    adjustmentReasons: z.array(z.string()).default(["Counted stock is different", "Damaged in store", "Leakage / breakage", "Expired", "Supplier replacement", "Found stock", "Other"]),
    allowNegativeCash: z.boolean().default(false),
  }).prefault({}),
  aging: z.object({
    buckets: z.array(z.number().int().positive()).default([30, 60, 90]),
  }).prefault({}),
  demo: z.object({ enabled: z.boolean().default(true) }).prefault({}),
});

export type AppSettings = z.infer<typeof settingsSchema>;
export const defaultSettings = (): AppSettings => settingsSchema.parse({});
