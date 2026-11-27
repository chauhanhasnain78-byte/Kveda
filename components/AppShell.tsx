"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ArrowLeftRight,
  Boxes,
  LayoutDashboard,
  PackageCheck,
  RotateCcw,
  ShoppingCart,
  Warehouse,
} from "lucide-react";
import { cn } from "./ui";

const NAV = [
  {
    href: "/dashboard",
    label: "Dashboard",
    short: "Dashboard",
    icon: LayoutDashboard,
    desc: "Live stock & audit",
  },
  { href: "/floor", label: "Floor Station", short: "Floor", icon: PackageCheck, desc: "Pack & dispatch" },
  { href: "/orders", label: "Order Intake", short: "Orders", icon: ShoppingCart, desc: "WhatsApp & parsing" },
  { href: "/inward", label: "Stock Inward", short: "Inward", icon: Warehouse, desc: "Factory challans" },
  { href: "/returns", label: "Returns", short: "Returns", icon: RotateCcw, desc: "Market & RTO" },
  { href: "/channels", label: "Channels", short: "Channels", icon: ArrowLeftRight, desc: "E-commerce hub" },
];

export default function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const active = NAV.find((item) => pathname?.startsWith(item.href)) ?? NAV[0];

  return (
    <div className="min-h-screen bg-slate-50">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[236px] flex-col border-r border-slate-200 bg-white lg:flex">
        <div className="flex items-center gap-2.5 px-5 py-5">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-900 text-[13px] font-bold text-white">
            KV
          </div>
          <div className="leading-tight">
            <p className="text-sm font-semibold tracking-tight text-slate-900">Khojati ERP</p>
            <p className="text-[10px] font-medium uppercase tracking-[0.14em] text-slate-400">
              Estd. 1847 · Mumbai
            </p>
          </div>
        </div>
        <nav className="flex-1 space-y-0.5 px-2.5 pt-2">
          {NAV.map((item) => {
            const isActive = pathname?.startsWith(item.href);
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "group flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition",
                  isActive
                    ? "bg-slate-900 text-white shadow-sm"
                    : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                )}
              >
                <Icon
                  className={cn("h-[18px] w-[18px]", isActive ? "text-emerald-300" : "text-slate-400")}
                />
                <span className="flex-1 font-medium">{item.label}</span>
              </Link>
            );
          })}
        </nav>
        <div className="m-3 rounded-lg bg-slate-50 p-3 ring-1 ring-inset ring-slate-200">
          <p className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-700">
            <Boxes className="h-3.5 w-3.5 text-slate-400" /> 162 authentic SKUs
          </p>
          <p className="mt-1 text-[11px] leading-snug text-slate-500">
            14 categories · 5 inflow channels · immutable double-entry ledger.
          </p>
        </div>
      </aside>

      <div className="lg:pl-[236px]">
        {/* Top bar */}
        <header className="safe-top sticky top-0 z-20 border-b border-slate-200 bg-white/85 backdrop-blur">
          <div className="flex h-14 items-center justify-between gap-3 px-4 sm:px-6">
            <div className="flex min-w-0 items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-md bg-slate-900 text-[11px] font-bold text-white lg:hidden">
                KV
              </div>
              <div className="min-w-0">
                <h1 className="truncate text-sm font-semibold tracking-tight text-slate-900">
                  {active.label}
                </h1>
                <p className="hidden truncate text-[11px] text-slate-500 sm:block">{active.desc}</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <span className="hidden items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-600/15 sm:inline-flex">
                <span className="h-1.5 w-1.5 animate-pulse-dot rounded-full bg-emerald-500" />
                Live sync
              </span>
              <Link
                href="/floor"
                className="btn-dark min-h-[36px] px-3 text-xs"
              >
                Floor station
              </Link>
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1440px] px-3 pb-28 pt-4 sm:px-6 sm:pb-10 sm:pt-6">
          {children}
        </main>
      </div>

      {/* Mobile sticky navigation */}
      <nav className="safe-bottom fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 backdrop-blur lg:hidden">
        <div className="grid grid-cols-6">
          {NAV.map((item) => {
            const isActive = pathname?.startsWith(item.href);
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "flex min-h-[56px] flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-[10px] font-medium transition",
                  isActive ? "text-emerald-700" : "text-slate-500"
                )}
              >
                <Icon className={cn("h-5 w-5", isActive && "text-emerald-600")} />
                <span className="truncate">{item.short}</span>
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
