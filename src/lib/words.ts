// Plain-English names for the codes stored in the database, so screens never show
// accounting jargon or raw codes. Keep these short and simple.
const WORDS: Record<string, string> = {
  posted: "saved",
  voided: "cancelled",
  corrected: "corrected",
  open: "to fix",
  reconciled: "fixed",
  quarantined: "on hold",
  disposed: "destroyed",
  draft: "draft",
  active: "active",
  inactive: "inactive",
  expired: "expired",
  returned: "returned",
  // payment types
  cash: "cash",
  credit: "credit (pay later)",
  partial: "part paid",
  // payment kinds
  receipt: "payment received",
  supplier_payment: "paid to supplier",
  customer_refund: "refund to customer",
  supplier_refund: "refund from supplier",
  // methods
  bank_transfer: "bank transfer",
  mobile_wallet: "mobile wallet",
  // stock conditions
  sellable: "can sell",
  damaged: "damaged",
  // account types
  cash_in_hand: "cash in hand",
  bank: "bank",
  wallet: "mobile wallet",
  // stock in/out types
  opening: "stock already in shop",
  purchase: "purchase",
  purchase_return: "purchase return",
  sale: "bill",
  sale_return: "sales return",
  adjustment_in: "added (correction)",
  adjustment_out: "removed (correction)",
  increase: "added (correction)",
  decrease: "reduced (correction)",
  damage: "damaged",
  expiry: "expired",
  quarantine: "put on hold",
  release: "hold removed",
  disposal: "destroyed",
  reversal: "cancelled",
  transfer: "money moved",
  equity_transaction: "owner money in / out",
  stock_adjustment: "stock correction",
  money_account: "cash / bank account",
  product: "medicine",
  variant: "packing",
  // account types
  asset: "what you have",
  liability: "to pay",
  equity: "owner money",
  capital: "owner put money in",
  drawing: "owner took money out",
  income: "income",
  expense: "expense",
  in_stock: "in stock",
  adjust_balance: "taken off customer balance",
  adjust_payable: "taken off supplier balance",
  refund: "refund",
};

export function say(code: string | null | undefined): string {
  if (!code) return "";
  return WORDS[code] ?? code.replace(/_/g, " ");
}

// Audit log actions such as "sale_posted" → "bill saved".
const TOKENS: Record<string, string> = {
  sale: "bill", posted: "saved", voided: "cancelled", created: "added", updated: "changed", product: "medicine",
  variant: "packing", opening: "old", reconcile: "fix", exception: "(sold without stock)", committed: "done",
  previewed: "checked", equity: "owner money", money: "cash/bank", adjustment: "correction", correct: "corrected",
  login: "log in", logout: "log out", failed: "failed", role: "role", permissions: "permissions", price: "rate",
  removed: "removed", set: "set", capital: "put in", drawing: "taken out",
};
export function sayAction(action: string): string {
  return action.split(/[_.:]/).map((t) => TOKENS[t] ?? t).join(" ");
}
