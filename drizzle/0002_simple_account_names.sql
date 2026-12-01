-- Plain-English names for the system ledger accounts (only where the name was never changed).
UPDATE "ledger_accounts" SET "name" = 'Money to receive from customers' WHERE "code" = '1100' AND "name" = 'Accounts Receivable (Customers)';
--> statement-breakpoint
UPDATE "ledger_accounts" SET "name" = 'Stock of medicines' WHERE "code" = '1200' AND "name" = 'Inventory — Poultry Medicines';
--> statement-breakpoint
UPDATE "ledger_accounts" SET "name" = 'Advance paid to suppliers' WHERE "code" = '1300' AND "name" = 'Supplier Advances (reclassified from AP debit balances)';
--> statement-breakpoint
UPDATE "ledger_accounts" SET "name" = 'Money to pay to suppliers' WHERE "code" = '2000' AND "name" = 'Accounts Payable (Suppliers)';
--> statement-breakpoint
UPDATE "ledger_accounts" SET "name" = 'Sales tax to pay' WHERE "code" = '2100' AND "name" = 'Sales Tax Payable';
--> statement-breakpoint
UPDATE "ledger_accounts" SET "name" = 'Advance received from customers' WHERE "code" = '2200' AND "name" = 'Customer Advances (reclassified from AR credit balances)';
--> statement-breakpoint
UPDATE "ledger_accounts" SET "name" = 'Owner money put in' WHERE "code" = '3000' AND "name" = 'Owner Capital';
--> statement-breakpoint
UPDATE "ledger_accounts" SET "name" = 'Owner money taken out' WHERE "code" = '3100' AND "name" = 'Owner Drawings';
--> statement-breakpoint
UPDATE "ledger_accounts" SET "name" = 'Old balances (before this app)' WHERE "code" = '3900' AND "name" = 'Opening Balance Equity';
--> statement-breakpoint
UPDATE "ledger_accounts" SET "name" = 'Sales' WHERE "code" = '4000' AND "name" = 'Sales Revenue';
--> statement-breakpoint
UPDATE "ledger_accounts" SET "name" = 'Discounts given' WHERE "code" = '4050' AND "name" = 'Sales Discounts';
--> statement-breakpoint
UPDATE "ledger_accounts" SET "name" = 'Sales returns' WHERE "code" = '4100' AND "name" = 'Sales Returns';
--> statement-breakpoint
UPDATE "ledger_accounts" SET "name" = 'Extra stock found' WHERE "code" = '4800' AND "name" = 'Inventory Adjustment Gains';
--> statement-breakpoint
UPDATE "ledger_accounts" SET "name" = 'Other income' WHERE "code" = '4900' AND "name" = 'Other Income';
--> statement-breakpoint
UPDATE "ledger_accounts" SET "name" = 'Buying cost of medicines sold' WHERE "code" = '5000' AND "name" = 'Cost of Goods Sold';
--> statement-breakpoint
UPDATE "ledger_accounts" SET "name" = 'Stock losses (damaged / expired)' WHERE "code" = '5100' AND "name" = 'Inventory Losses (damage, expiry, write-off)';
--> statement-breakpoint
UPDATE "ledger_accounts" SET "name" = 'Cash short / corrections' WHERE "code" = '6990' AND "name" = 'Cash Shortage / Adjustments';
--> statement-breakpoint
UPDATE "ledger_accounts" SET "name" = regexp_replace("name", ' Expense$', ' (expense)') WHERE "type" = 'expense' AND "name" LIKE '% Expense';
