export const PERMISSIONS = {
  "dashboard.view": "View dashboard",
  "sales.view": "View sales",
  "sales.create": "Create sales / POS",
  "sales.return": "Record sales returns",
  "sales.correct": "Correct or void sales",
  "sales.price_override": "Override sale price",
  "sales.stock_override": "Sell beyond available stock (override)",
  "purchases.view": "View purchases",
  "purchases.create": "Create purchases",
  "purchases.return": "Record purchase returns",
  "purchases.correct": "Correct or void purchases",
  "products.view": "View products",
  "products.manage": "Manage products, variants and prices",
  "inventory.view": "View stock and batches",
  "inventory.adjust": "Stock corrections, quarantine, disposal",
  "inventory.reconcile": "Reconcile stock exceptions",
  "customers.view": "View customers",
  "customers.manage": "Manage customers",
  "suppliers.view": "View suppliers",
  "suppliers.manage": "Manage suppliers",
  "payments.view": "View payments and receipts",
  "payments.receive": "Record customer receipts",
  "payments.pay": "Record supplier payments",
  "payments.correct": "Void payments",
  "accounts.view": "View cash and bank",
  "accounts.manage": "Manage accounts, transfers, capital/drawings",
  "expenses.view": "View expenses",
  "expenses.manage": "Record and correct expenses",
  "reports.view": "View operational reports",
  "reports.financial": "View financial reports (journal, trial balance, cash flow)",
  "costs.view": "View purchase costs, COGS and stock cost",
  "profit.view": "View profit and margins",
  "data.export": "Export data (PDF/Excel)",
  "data.import": "Import data",
  "users.manage": "Manage users and roles",
  "settings.manage": "Manage business settings",
  "audit.view": "View audit log",
  "demo.reset": "Reset demo data",
} as const;

export type Permission = keyof typeof PERMISSIONS;
export const ALL_PERMISSIONS = Object.keys(PERMISSIONS) as Permission[];

const viewOnly: Permission[] = [
  "dashboard.view", "sales.view", "purchases.view", "products.view", "inventory.view", "customers.view",
  "suppliers.view", "payments.view", "accounts.view", "expenses.view", "reports.view",
];

export const DEFAULT_ROLES: { key: string; name: string; description: string; permissions: Permission[] }[] = [
  { key: "owner", name: "Owner / Admin", description: "Full access including costs, profit, users and settings", permissions: ALL_PERMISSIONS },
  {
    key: "manager", name: "Manager", description: "Runs daily operations; sees costs and profit; no user or demo administration",
    permissions: ALL_PERMISSIONS.filter((p) => !["users.manage", "demo.reset", "settings.manage"].includes(p)),
  },
  {
    key: "sales", name: "Sales", description: "Bills, customers and payments. Cannot see buying cost or profit.",
    permissions: ["dashboard.view", "sales.view", "sales.create", "sales.return", "products.view", "inventory.view",
      "customers.view", "customers.manage", "payments.view", "payments.receive", "reports.view"],
  },
  {
    key: "inventory", name: "Stock", description: "Purchases, batches and stock control",
    permissions: ["dashboard.view", "products.view", "products.manage", "inventory.view", "inventory.adjust", "inventory.reconcile",
      "purchases.view", "purchases.create", "purchases.return", "suppliers.view", "suppliers.manage", "costs.view", "reports.view"],
  },
  { key: "readonly", name: "Read-only", description: "View operational records without costs or profit", permissions: viewOnly },
];
