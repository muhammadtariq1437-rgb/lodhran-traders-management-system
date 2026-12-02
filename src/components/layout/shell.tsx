"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { LayoutDashboard, ShoppingCart, Receipt, Undo2, Users, Truck, PackagePlus, ClipboardList, PackageMinus, Pill, Boxes, ArrowLeftRight, SlidersHorizontal, AlarmClock, ShieldAlert, HandCoins, Landmark, Wallet, TrendingUp, BarChart3, Settings, UserCog, ScrollText, FileSpreadsheet, DatabaseBackup, UserPlus, Banknote, MoreHorizontal, PanelLeftOpen, PanelLeftClose, Menu, Search, Plus, Bell, KeyRound, LogOut } from "lucide-react";
import clsx from "clsx";
import type { NavSection } from "@/lib/nav";

const ICONS: Record<string, React.ComponentType<{ className?: string }>> = { LayoutDashboard, ShoppingCart, Receipt, Undo2, Users, Truck, PackagePlus, ClipboardList, PackageMinus, Pill, Boxes, ArrowLeftRight, SlidersHorizontal, AlarmClock, ShieldAlert, HandCoins, Landmark, Wallet, TrendingUp, BarChart3, Settings, UserCog, ScrollText, FileSpreadsheet, DatabaseBackup, UserPlus, Banknote, MoreHorizontal };
function Icon({ name, className }: { name: string; className?: string }) {
  const C = ICONS[name];
  return C ? <C className={className} /> : null;
}

export function Shell({ nav, user, alerts, quickActions, demo, brand, notice, children }: {
  nav: NavSection[]; user: { name: string; role: string }; alerts: number; demo: boolean;
  brand: { name: string; tagline: string }; notice: { tone: "warn" | "readonly"; text: string } | null;
  quickActions: { href: string; label: string; icon: string }[]; children: ReactNode;
}) {
  const path = usePathname();
  const router = useRouter();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [menu, setMenu] = useState<null | "quick" | "profile">(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try { setCollapsed(localStorage.getItem("lt.sidebar") === "1"); } catch { /* storage unavailable */ }
  }, []);
  useEffect(() => { setMobileOpen(false); setMenu(null); }, [path]);
  useEffect(() => {
    const h = (e: MouseEvent) => { if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenu(null); };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, []);
  // Keyboard shortcut: "/" focuses global search, Alt+N opens POS.
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      const typing = t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT";
      if (e.key === "/" && !typing) { e.preventDefault(); document.getElementById("global-search")?.focus(); }
      if (e.altKey && e.key.toLowerCase() === "n") { e.preventDefault(); router.push("/pos"); }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [router]);

  const toggle = () => { const v = !collapsed; setCollapsed(v); try { localStorage.setItem("lt.sidebar", v ? "1" : "0"); } catch { /* ignore */ } };
  const isActive = (href: string) => (href === "/" ? path === "/" : path === href || (path.startsWith(href + "/") && !nav.some((s) => s.items.some((i) => i.href !== href && i.href.startsWith(href + "/") && path.startsWith(i.href)))));

  const sidebar = (
    <nav aria-label="Main" className="flex h-full flex-col">
      <div className={clsx("flex h-14 shrink-0 items-center gap-2 border-b border-white/10 px-3", collapsed && "lg:justify-center lg:px-0")}>
        <img src="/api/brand/logo" alt="" className="size-8 rounded-lg bg-white object-contain ring-1 ring-white/15" />
        <div className={clsx("min-w-0 leading-tight", collapsed && "lg:hidden")}>
          <p className="truncate text-sm font-extrabold uppercase tracking-wide text-white">{brand.name}</p>
          <p className="truncate text-[10px] text-soft/80">{brand.tagline}</p>
        </div>
      </div>
      <div className="flex-1 overflow-y-auto px-2 py-3">
        {nav.map((s) => {
          const list = (
            <ul className="space-y-0.5">
              {s.items.map((i) => {
                const active = isActive(i.href);
                return (
                  <li key={i.href}>
                    <Link href={i.href} title={collapsed ? i.label : undefined} aria-current={active ? "page" : undefined} onClick={() => setMobileOpen(false)}
                      className={clsx("flex items-center gap-2.5 rounded-lg px-2 font-medium transition",
                        s.more ? "py-1.5 text-[13px]" : "py-2 text-sm",
                        active ? "bg-white/12 text-white shadow-[inset_2px_0_0_#6366F1]" : "text-slate-300 hover:bg-white/6 hover:text-white",
                        collapsed && "lg:justify-center lg:px-0")}>
                      <Icon name={i.icon} className="size-4 shrink-0" />
                      <span className={clsx("truncate", collapsed && "lg:hidden")}>{i.label}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          );
          if (s.more) {
            const anyActive = s.items.some((i) => isActive(i.href));
            return (
              <details key={s.title} className="group mb-3 border-t border-white/10 pt-2" open={anyActive || undefined}>
                <summary className={clsx("flex cursor-pointer list-none items-center gap-2 rounded-lg px-2 py-1.5 text-[12px] font-semibold text-soft/70 hover:text-white", collapsed && "lg:justify-center")}>
                  <Icon name="MoreHorizontal" className="size-4 shrink-0" />
                  <span className={clsx(collapsed && "lg:hidden")}>More options</span>
                </summary>
                <div className="mt-1">{list}</div>
              </details>
            );
          }
          return (
            <div key={s.title} className="mb-3">
              <p className={clsx("mb-1 px-2 text-[10px] font-semibold uppercase tracking-wider text-soft/50", collapsed && "lg:hidden")}>{s.title}</p>
              {list}
            </div>
          );
        })}
      </div>
      <button onClick={toggle} className="hidden h-10 shrink-0 items-center justify-center gap-2 border-t border-white/10 text-xs text-slate-400 hover:text-white lg:flex" aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}>
        {collapsed ? <PanelLeftOpen className="size-4" /> : <><PanelLeftClose className="size-4" /> Collapse</>}
      </button>
    </nav>
  );

  return (
    <div className="flex min-h-dvh">
      <aside className={clsx("no-print fixed inset-y-0 left-0 z-40 hidden bg-navy transition-[width] lg:block", collapsed ? "w-16" : "w-60")}>{sidebar}</aside>
      {mobileOpen && (
        <div className="no-print fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-navy/50" onClick={() => setMobileOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-64 bg-navy shadow-2xl">{sidebar}</aside>
        </div>
      )}
      <div className={clsx("flex min-w-0 flex-1 flex-col", collapsed ? "lg:pl-16" : "lg:pl-60")}>
        {notice && <div role="status" className={clsx("no-print px-4 py-2 text-center text-sm font-semibold", notice.tone === "readonly" ? "bg-red-600 text-white" : "bg-amber-300 text-amber-950")}>{notice.text}</div>}
        {demo && <div className="no-print bg-amber-400 px-4 py-1 text-center text-xs font-semibold text-amber-950">DEMO ENVIRONMENT — fictional demonstration data. Do not enter real business records.</div>}
        <header className="no-print sticky top-0 z-30 flex h-14 items-center gap-2 border-b border-line bg-white/95 px-3 backdrop-blur sm:px-4">
          <button className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 lg:hidden" onClick={() => setMobileOpen(true)} aria-label="Open menu"><Menu className="size-5" /></button>
          <img src="/api/brand/logo" alt="" className="size-7 rounded-md bg-white object-contain lg:hidden" />
          <form action="/search" className="relative max-w-md flex-1" role="search">
            <label htmlFor="global-search" className="sr-only">Search customers, suppliers, medicines, bills</label>
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted" />
            <input id="global-search" name="q" placeholder="Search customers, medicines, bills…  ( / )" className="input h-9 bg-slate-50 pl-8" autoComplete="off" />
          </form>
          <div className="ml-auto flex items-center gap-1" ref={menuRef}>
            <div className="relative">
              <button onClick={() => setMenu(menu === "quick" ? null : "quick")} className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-3 text-sm font-semibold text-white hover:bg-primary-hover" aria-haspopup="menu" aria-expanded={menu === "quick"}>
                <Plus className="size-4" /><span className="hidden sm:inline">New</span>
              </button>
              {menu === "quick" && (
                <div role="menu" className="absolute right-0 mt-1 w-52 rounded-lg border border-line bg-white py-1 shadow-xl">
                  {quickActions.map((q) => (
                    <Link role="menuitem" key={q.href} href={q.href} className="flex items-center gap-2 px-3 py-2 text-sm hover:bg-slate-50"><Icon name={q.icon} className="size-4 text-primary" />{q.label}</Link>
                  ))}
                </div>
              )}
            </div>
            <Link href="/inventory/alerts" className="relative rounded-lg p-2 text-slate-600 hover:bg-slate-100" aria-label={`${alerts} stock alerts`}>
              <Bell className="size-5" />
              {alerts > 0 && <span className="num absolute -right-0.5 -top-0.5 min-w-4 rounded-full bg-danger px-1 text-center text-[10px] font-bold leading-4 text-white">{alerts > 99 ? "99+" : alerts}</span>}
            </Link>
            <div className="relative">
              <button onClick={() => setMenu(menu === "profile" ? null : "profile")} className="flex items-center gap-2 rounded-lg px-2 py-1 hover:bg-slate-100" aria-haspopup="menu" aria-expanded={menu === "profile"}>
                <span className="flex size-8 items-center justify-center rounded-full bg-info-bg text-xs font-bold text-primary">{user.name.split(" ").map((w) => w[0]).slice(0, 2).join("").toUpperCase()}</span>
                <span className="hidden text-left leading-tight md:block"><span className="block text-sm font-semibold">{user.name}</span><span className="block text-[11px] text-muted">{user.role}</span></span>
              </button>
              {menu === "profile" && (
                <div role="menu" className="absolute right-0 mt-1 w-48 rounded-lg border border-line bg-white py-1 shadow-xl">
                  <Link role="menuitem" href="/account" className="flex items-center gap-2 px-3 py-2 text-sm hover:bg-slate-50"><KeyRound className="size-4" />Change password</Link>
                  <form action="/api/auth/logout" method="post">
                    <button role="menuitem" className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-danger hover:bg-slate-50"><LogOut className="size-4" />Sign out</button>
                  </form>
                </div>
              )}
            </div>
          </div>
        </header>
        <main className="flex-1 px-3 py-4 sm:px-5 lg:px-6">{children}</main>
      </div>
    </div>
  );
}
