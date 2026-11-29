import type { Permission } from "./permissions";

export type NavItem = { href: string; label: string; icon: string; perm: Permission };
export type NavSection = { title: string; items: NavItem[] };

export const NAV: NavSection[] = [
  { title: "Overview", items: [{ href: "/", label: "Dashboard", icon: "LayoutDashboard", perm: "dashboard.view" }] },
  { title: "Sales", items: [
    { href: "/pos", label: "New sale (POS)", icon: "ShoppingCart", perm: "sales.create" },
    { href: "/sales", label: "Sales invoices", icon: "Receipt", perm: "sales.view" },
    { href: "/sales/returns", label: "Sales returns", icon: "Undo2", perm: "sales.view" },
  ] },
  { title: "Parties", items: [
    { href: "/customers", label: "Customers", icon: "Users", perm: "customers.view" },
    { href: "/suppliers", label: "Suppliers", icon: "Truck", perm: "suppliers.view" },
  ] },
  { title: "Purchases", items: [
    { href: "/purchases/new", label: "New purchase", icon: "PackagePlus", perm: "purchases.create" },
    { href: "/purchases", label: "Purchase invoices", icon: "ClipboardList", perm: "purchases.view" },
    { href: "/purchases/returns", label: "Purchase returns", icon: "PackageMinus", perm: "purchases.view" },
  ] },
  { title: "Inventory", items: [
    { href: "/products", label: "Medicines", icon: "Pill", perm: "products.view" },
    { href: "/inventory", label: "Stock & batches", icon: "Boxes", perm: "inventory.view" },
    { href: "/inventory/movements", label: "Stock movements", icon: "ArrowLeftRight", perm: "inventory.view" },
    { href: "/inventory/adjustments", label: "Adjustments", icon: "SlidersHorizontal", perm: "inventory.view" },
    { href: "/inventory/alerts", label: "Expiry & reorder", icon: "AlarmClock", perm: "inventory.view" },
    { href: "/inventory/exceptions", label: "Stock exceptions", icon: "ShieldAlert", perm: "inventory.view" },
  ] },
  { title: "Finance", items: [
    { href: "/payments", label: "Receipts & payments", icon: "HandCoins", perm: "payments.view" },
    { href: "/accounts", label: "Cash & bank", icon: "Landmark", perm: "accounts.view" },
    { href: "/expenses", label: "Expenses", icon: "Wallet", perm: "expenses.view" },
    { href: "/profit-loss", label: "Profit & loss", icon: "TrendingUp", perm: "profit.view" },
  ] },
  { title: "Reports", items: [{ href: "/reports", label: "All reports", icon: "BarChart3", perm: "reports.view" }] },
  { title: "Administration", items: [
    { href: "/settings", label: "Business settings", icon: "Settings", perm: "settings.manage" },
    { href: "/settings/users", label: "Users & roles", icon: "UserCog", perm: "users.manage" },
    { href: "/settings/audit", label: "Audit log", icon: "ScrollText", perm: "audit.view" },
    { href: "/settings/data", label: "Import / export", icon: "FileSpreadsheet", perm: "data.import" },
    { href: "/settings/backup", label: "Backup & demo", icon: "DatabaseBackup", perm: "settings.manage" },
  ] },
];
