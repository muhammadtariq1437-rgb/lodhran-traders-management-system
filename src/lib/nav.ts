import type { Permission } from "./permissions";

export type NavItem = { href: string; label: string; icon: string; perm: Permission };
export type NavSection = { title: string; items: NavItem[]; more?: boolean };

// Daily work stays visible; everything an accountant needs rarely sits under "More".
export const NAV: NavSection[] = [
  { title: "Daily work", items: [
    { href: "/", label: "Dashboard", icon: "LayoutDashboard", perm: "dashboard.view" },
    { href: "/pos", label: "New bill", icon: "ShoppingCart", perm: "sales.create" },
    { href: "/sales", label: "Bills", icon: "Receipt", perm: "sales.view" },
    { href: "/products", label: "Medicines & rates", icon: "Pill", perm: "products.view" },
    { href: "/customers", label: "Customers", icon: "Users", perm: "customers.view" },
    { href: "/purchases/new", label: "Add stock (purchase)", icon: "PackagePlus", perm: "purchases.create" },
    { href: "/payments", label: "Payments", icon: "HandCoins", perm: "payments.view" },
    { href: "/expenses", label: "Expenses", icon: "Wallet", perm: "expenses.view" },
    { href: "/reports", label: "Reports", icon: "BarChart3", perm: "reports.view" },
  ] },
  { title: "More", more: true, items: [
    { href: "/suppliers", label: "Suppliers", icon: "Truck", perm: "suppliers.view" },
    { href: "/purchases", label: "Purchase bills", icon: "ClipboardList", perm: "purchases.view" },
    { href: "/sales/returns", label: "Sales returns", icon: "Undo2", perm: "sales.view" },
    { href: "/purchases/returns", label: "Purchase returns", icon: "PackageMinus", perm: "purchases.view" },
    { href: "/inventory", label: "Stock & batches", icon: "Boxes", perm: "inventory.view" },
    { href: "/inventory/alerts", label: "Expiry & low stock", icon: "AlarmClock", perm: "inventory.view" },
    { href: "/inventory/movements", label: "Stock in / out", icon: "ArrowLeftRight", perm: "inventory.view" },
    { href: "/inventory/adjustments", label: "Stock corrections", icon: "SlidersHorizontal", perm: "inventory.view" },
    { href: "/inventory/exceptions", label: "Sold without stock", icon: "ShieldAlert", perm: "inventory.view" },
    { href: "/accounts", label: "Cash & bank", icon: "Landmark", perm: "accounts.view" },
    { href: "/profit-loss", label: "Profit & loss", icon: "TrendingUp", perm: "profit.view" },
    { href: "/settings", label: "Business settings", icon: "Settings", perm: "settings.manage" },
    { href: "/settings/users", label: "Users & roles", icon: "UserCog", perm: "users.manage" },
    { href: "/settings/audit", label: "Activity log", icon: "ScrollText", perm: "audit.view" },
    { href: "/settings/data", label: "Import / download", icon: "FileSpreadsheet", perm: "data.import" },
    { href: "/settings/backup", label: "Backup & demo", icon: "DatabaseBackup", perm: "settings.manage" },
  ] },
];
