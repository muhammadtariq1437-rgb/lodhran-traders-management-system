# Production handover (after client approves the demo)

1. **Isolated database**: create a new Neon production branch/database. Never copy demo data.
2. **Environment**: new Vercel production env vars pointing at it, `APP_ENV=production` (disables demo banner and demo reset).
3. `npm run db:migrate` then `npm run db:seed` (no `--demo`). This creates the chart of accounts, roles, units, the walk-in customer and the **39 confirmed medicine names** — names only.
4. **Real admins**: sign in with the printed owner password, change it, create real staff users, remove/deactivate the seeded staff user, and remove demo credentials from wherever they were shared.
5. **Business profile**: enter the real address, confirm phones, stamp preference, paper size, prefixes, tax (only if your accountant confirms a rate).
6. **Products**: configure each of the 39 medicines' real variants, units/conversions, prices and reorder levels (or import via template).
7. **Parties & opening balances**: import customers/suppliers with *verified* opening balances as of the go-live date.
8. **Opening stock**: count shelf stock by batch with expiry and actual cost; import or enter on each medicine.
9. **Reconcile**: Reports → Subledger reconciliation (all zeros), Stock reconciliation, Trial balance (balanced), cash opening balances = physical cash/bank.
10. **Backup check**: verify Neon restore (see DEPLOYMENT.md) and do a first Excel export.
11. **Acceptance**: run one real purchase, sale, receipt, return and expense; check invoice PDF and WhatsApp share; then go live.

Never migrate fictional demo transactions into production.
