# Lodhran Traders — Implementation Checklist

Authoritative spec: `MASTER_PROMPT.md`. This file is the resumable progress record. Status: `[x]` done & verified, `[~]` partial, `[ ]` not started, `[!]` blocked (needs client).

## Blockers needing the client
- [x] Reference images received; client logo adopted as primary brand; circular stamp cropped to `public/brand/stamp.png`.
- [!] GitHub: session token invalid — needs empty private repo `lodhran-traders-management-system` or GitHub reconnection.
- [!] Persistent Postgres for live demo (Neon free tier recommended) — connection string or Vercel Marketplace approval.
- [!] Vercel team scope `tariq-f794` authorization link (single-use, 10 min).
- [!] Business address (configurable; omitted until supplied).

## Phase 1 — Inspect & plan
- [x] Spec read; environment inspected (Node 22, PG16 local, Vercel MCP, gh token invalid)
- [x] Stack: Next.js 15 App Router, TS strict, Tailwind v4, Drizzle + postgres-js, Zod v4, decimal.js, bcrypt sessions, Recharts, @react-pdf/renderer, ExcelJS, Vitest, Playwright

## Phase 2 — Foundation
- [x] Normalized schema (`src/db/schema.ts`) + versioned migrations (`drizzle/`)
- [x] DB guards: append-only audit trigger; deferred balanced-journal constraint trigger
- [x] Session auth (hashed tokens, httpOnly cookie, throttled login, audit of login/logout)
- [x] Roles: owner, manager, sales, inventory, read-only; granular permissions (`src/lib/permissions.ts`)
- [x] Logo variants from client SVG (light/dark/transparent/mono/stacked/icon/favicon/PNG)
- [x] Branded layout: navy collapsible sidebar, header, breadcrumbs, global search, alerts, quick actions

## Phase 3 — Core
- [x] 39 confirmed names seeded, names-only, flagged "requires configuration"
- [x] Product/variant/unit conversion services, customer-specific prices, opening stock
- [x] Customers/suppliers services with traceable opening balances
- [x] Purchases: atomic posting, batches, landed cost, freight capitalize XOR expense, immediate payment
- [x] Purchase returns (quantity/prior-return/batch validation, payable or refund settlement)
- [x] Sales/POS: manual batch selection, split lines, expiry block, oversell override w/ permission+reason+exception, pricing priority, idempotency, row locks
- [x] Sales returns (original prices/costs, dispositions sellable/damaged/expired/quarantined, refund or balance)
- [x] Void/correct sales, purchases, expenses, payments with blockers + impact preview
- [x] UI for all of the above

## Phase 4 — Finance
- [x] Double-entry ledger, system chart of accounts, reversal
- [x] Receipts/supplier payments with invoice allocations; advances via party subledger sign
- [x] Cash/bank accounts, transfers, capital/drawings, authorized cash adjustments, overdraft guard
- [x] Expenses with categories mapped to ledger accounts
- [x] P&L from the ledger; product/customer profitability; trend
- [x] UI

## Phase 5 — Dashboard, reports, documents
- [x] Dashboard metrics/charts/alerts
- [x] Reports suite + aging
- [x] A4/A5 PDFs; WhatsApp share; Excel exports w/ formula-injection guard
- [x] Imports with preview/validation

## Phase 6 — Admin
- [x] Settings UI, users, roles, audit viewer, backup docs, demo reset (scoped to org)

## Phase 7 — QA
- [x] Mandatory accounting scenario test (passes)
- [x] Invoice math 150,000 + 85,000 − 25,000 = 210,000 (passes)
- [x] Multi-batch 10×800 + 5×850 = 12,250 & historical stability (passes)
- [x] Integration tests: 32 passing (returns, overrides, expiry, permissions, concurrency, idempotency, tax, conversions, corrections, transfers, imports, demo isolation)
- [x] E2E (9 Playwright tests incl. 1366/1920/tablet/390 overflow) + visual QA; production build passes

## Phase 8 — Delivery
- [!] GitHub push · [!] Neon DB · [!] Vercel deploy & live verification · [x] README, user guide, deployment, handover
