# Lodhran Traders — User Guide

## 1. Signing in
Open the app link and sign in with the username and password the owner gave you. A temporary password must be changed at first sign-in (My account → Change password). There is no public registration. Five failed attempts lock sign-in for 15 minutes.

Shortcuts: press **/** to search; **Alt+N** opens a new sale.

## 2. Business profile (owner)
Administration → **Business settings**: name, Dr M Faheem, phones, address (blank until you enter it — it is then printed on documents), tagline, footer, paper size (A4/A5), whether to print the shop stamp, batch numbers on invoices, document prefixes, tax (off by default — no rate is assumed), expiry warning days (30/60/90), aging buckets, adjustment reasons, units, expense categories and payment methods.

## 3. Medicines, variants and opening stock
Inventory → **Medicines**. The 39 confirmed names are pre-loaded and marked **Requires configuration** — the system never invents packaging, prices or manufacturers.
1. Open a medicine → **Add variant** (e.g. “1 L bottle”). Choose the **base unit** (stock is counted in it), add conversions (e.g. Carton = 12 bottles), default sale rate, minimum rate, purchase rate and reorder level.
2. Existing shelf stock: on the medicine page use **Record opening stock** (batch no., quantity, actual cost, expiry). Unknown cost may be left blank — it is flagged provisional.
3. Bulk loading: Administration → **Import / export** → download the template, fill it, upload, review the preview (errors and duplicates are listed and skipped), then import.

## 4. Customers and suppliers
Parties → **Customers / Suppliers** → New. Enter phones/WhatsApp, city, payment terms (used for aging), credit limit, and an **opening balance** (positive = they owe you / you owe them; negative = advance). Each party page shows the running ledger statement for any period with PDF/Excel, open invoices, and WhatsApp balance sharing. Customer-specific prices are set on the customer page.

## 5. Purchases
Purchases → **New purchase**: supplier, date, supplier invoice no., lines (medicine, unit, quantity, rate, discount, **batch no., expiry**, sale rate). Freight/bilty: choose **stock cost** (spread over lines) or **expense** — never both — and whether it is on the supplier's bill or paid from cash. Choose cash/credit/partial and the paying account. Posting creates batches, stock, payable, payment and journal together.

Return to supplier: open the purchase → **Return** (expired or quarantined stock can be returned).

## 6. Sales (POS) — manual batch selection
Sales → **New sale**:
1. Pick the customer (walk-in = cash only) or create one with the person icon. The previous balance shows immediately.
2. Search the medicine, choose the unit and quantity. The price comes from the customer's special price, otherwise the default rate. Changing it requires permission and a reason.
3. **Select batches yourself**: type quantities against batches or press **Use**. Expired and quarantined batches are blocked. You may split a line over several batches. There is no automatic FIFO/FEFO.
4. Discounts, (optional) tax, cash/credit/partial and the receiving account.
5. **Post sale**. Print A4/A5, share on WhatsApp (opens the customer's chat with a summary; attach the PDF via Share/Download), or open the invoice.

The invoice shows invoice total, paid, **current invoice balance**, **previous balance** and the **grand total balance** — figures as at posting time.

Unsaved POS lines are kept as a draft in your browser and restored next time.

## 7. Receipts and supplier payments
Finance → **Receipts & payments** → Receive / Pay supplier. Optionally allocate to specific invoices (or “Oldest first”); the rest reduces the general balance or becomes an advance. Methods: cash, bank transfer, cheque, Easypaisa, JazzCash, other — recorded only, no automatic bank or wallet connection.

## 8. Returns
Open the sales invoice → **Return**. Enter quantities and condition: sellable (back to batch), quarantine, expired, or damaged (written off). Settle by reducing the balance or refunding cash.

## 9. Expenses, cash and bank
Finance → **Expenses**: bilty/freight, rent, salaries, utilities, software, etc. **Cash & bank**: balances, cash book per account, transfers between accounts, owner capital/drawings and authorised cash adjustments. Overdrawing is blocked unless an account allows it.

## 10. Stock control
Inventory → **Stock & batches** (filters: sellable, expiring, expired, quarantined, negative), batch pages show the full movement ledger. **Adjustments**: count corrections, damage, expiry write-offs, quarantine/release, disposal — each needs a reason. **Expiry & reorder** lists alerts. **Stock exceptions** lists authorised oversales to reconcile.

## 11. Corrections
Posted documents are never deleted. Use **Correct** (opens the original in the form, posts a replacement and reverses the original in one step) or **Void**, both with a reason and impact preview. Purchases whose stock was already sold cannot be voided until reconciled.

## 12. Profit & loss and reports
Finance → **Profit & loss**: any period (today … last year, custom), compared with the previous period; drill into product and customer profitability. **Reports**: sales, purchases, aging, stock valuation, expiry, reconciliation, cash flow, trial balance, journal — each with PDF and Excel. Costs and profit are only visible to the owner and authorised roles.

## 13. Users and roles (owner)
Administration → **Users & roles**: add users (temporary password shown once), change roles, deactivate, reset passwords, and adjust role permissions. **Audit log** records logins, postings, corrections, overrides, price changes, settings, imports and demo resets.
