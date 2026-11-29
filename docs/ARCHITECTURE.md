# Architecture notes

- **Layers**: UI (`src/app`, `src/components`) → server actions/route handlers (auth + permission checks, `src/server/action-helpers.ts`) → domain services (`src/server/*`, pure TypeScript taking a `Ctx`) → Drizzle/PostgreSQL.
- **Atomic posting**: each document posts inside one DB transaction: rows, batch movements, journal entry, immediate payment, audit. Customer/supplier rows and batches are locked `FOR UPDATE` (batches in sorted order) to prevent overselling and balance races. Idempotency keys make double submissions return the first result.
- **Ledger**: one AR and one AP control account with party IDs on lines (subledger). Positive/negative party balance = receivable/advance; reports reclassify for presentation. P&L and balances are computed from the journal, so they always agree.
- **Inventory**: quantities in a variant's base unit; each purchase line creates a batch with landed unit cost (4 dp). `batches.available_qty` is maintained transactionally with `stock_movements` and reconciled by a report.
- **Snapshots**: invoices store business, customer, line and balance snapshots at posting; reprints never change after later edits.
- **Security**: hashed session tokens in httpOnly cookies, bcrypt(12), login throttling, server-side permission checks on every page/action/API/PDF/export, restricted cost fields never queried for unauthorised roles, security headers, parameterised SQL, spreadsheet formula neutralisation, append-only audit trigger.
- **Money**: PostgreSQL `numeric`, `decimal.js`, half-up rounding to paisa; invoice discount/tax/freight allocation uses largest-remainder so parts sum exactly.
