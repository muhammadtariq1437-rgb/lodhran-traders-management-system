# Lodhran Traders — Poultry Medicine Trading & Ledger System

Database-backed sales, purchase, batch inventory and double-entry ledger application for **Lodhran Traders** (Dr M Faheem · 0304-4294952 · 0340-8883009), dealers in all kinds of poultry medicines. Trading only — no clinical or prescribing features.

## Stack
- **Next.js 15** (App Router, server components & server actions), **TypeScript strict**, **Tailwind CSS v4**
- **PostgreSQL** via **Drizzle ORM** (`postgres-js` driver, transaction-pooler compatible), versioned SQL migrations in `drizzle/`
- **Zod v4** server validation, **decimal.js** money math (PostgreSQL `numeric`), **bcrypt** password hashing + hashed DB sessions
- **@react-pdf/renderer** (A4/A5 branded PDFs), **ExcelJS** (exports/imports), **Recharts** (dashboard charts)
- **Vitest** (unit + integration against a real Postgres), **Playwright** (E2E)

## Project layout
```
src/db/schema.ts              Normalized schema (orgs/branches, users/roles, catalogue, batches, movements, sales, purchases, payments, journal…)
drizzle/                      Versioned migrations (0001 adds append-only audit + deferred balanced-journal triggers)
src/server/accounting/        Double-entry engine (postJournal, reversal, balances, trial balance)
src/server/inventory/         Batch locking, stock movements, adjustments, exception reconciliation
src/server/sales|purchasing|finance/  Atomic posting services (sales, returns, purchases, payments, expenses, transfers, capital)
src/server/reports/           P&L, statements, cash books, report registry (screen + PDF + Excel from one definition)
src/server/pdf/               Branded document renderer and builders
src/app/(app)/…               Authenticated UI; src/app/api/… PDF, export, import-template, health
tests/                        unit, integration (accounting scenarios), e2e
docs/                         Checklist, user guide, deployment & handover
```

## Local setup
```bash
npm install
cp .env.example .env            # set DATABASE_URL (and DATABASE_URL_UNPOOLED for migrations)
npm run db:migrate              # apply migrations
npm run db:seed                 # org, chart of accounts, roles, units, 39 medicine names, owner + staff users
npm run db:seed-demo            # …or the same plus clearly fictional demo transactions
npm run dev
```
The seed prints generated owner/staff passwords **once** (or uses `SEED_*_PASSWORD` env vars). Nothing is stored in plain text and no credentials are committed.

## Tests
```bash
TEST_DATABASE_URL=postgres://…/lodhran_test npm test         # unit + integration (wipes and migrates the TEST database)
E2E_OWNER_PASS=… E2E_STAFF_PASS=… npm run test:e2e           # against a running demo server (BASE=http://localhost:3000)
```

## Build & deploy
`npm run build && npm start`. Deployment to Vercel + Neon is described in [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md). Production transition steps are in [`docs/HANDOVER.md`](docs/HANDOVER.md). Daily usage is in [`docs/USER_GUIDE.md`](docs/USER_GUIDE.md).

## Key accounting rules (enforced in code and tested)
- Credit sale: Dr AR / Cr Sales (gross), Dr Sales Discounts, Cr Tax Payable; Dr COGS / Cr Inventory at the **manually selected batches' actual cost**.
- Receipt: Dr Cash/Bank / Cr AR. Credit purchase: Dr Inventory / Cr AP. Supplier payment: Dr AP / Cr Cash. Expense: Dr Expense / Cr Cash.
- Opening balances post against **Opening Balance Equity**, never revenue or expense. Transfers and capital/drawings are never P&L.
- Freight/bilty is either capitalized into batch cost **or** expensed — never both.
- Every journal entry must balance (validated in code and by a deferred DB constraint trigger). Audit logs are append-only at DB level.
- Expired stock can never be sold; insufficient-stock overrides need a permission + reason and create a reconcilable exception; unknown costs stay provisional.
