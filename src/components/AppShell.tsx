"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  Archive,
  BarChart3,
  Bell,
  Calculator,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  Database,
  FileText,
  Gamepad2,
  Headset,
  History,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  MessageSquare,
  Monitor,
  MonitorPlay,
  Cctv,
  Package,
  Palette,
  Receipt,
  Search,
  Settings,
  ShieldCheck,
  ShoppingCart,
  Smartphone,
  Trash2,
  Truck,
  Users,
  Wallet,
  Warehouse,
  X,
} from "lucide-react";
import { useAuth } from "./AuthProvider";
import { BrandLogo } from "./BrandLogo";
import { formatJalaliDateLong, formatJalaliDateTime, toPersianDigits } from "@/lib/jalali";

interface NavItem {
  label: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  module: string;
}

interface NavGroup {
  title: string;
  items: NavItem[];
}

const NAV_GROUPS: NavGroup[] = [
  {
    title: "نمای کلی",
    items: [
      { label: "داشبورد مدیریت ۱", href: "/dashboard", icon: LayoutDashboard, module: "dashboard" },
      { label: "داشبورد بازی‌ها ۲", href: "/dashboard/games", icon: MonitorPlay, module: "games" },
      { label: "داشبورد دوربین ۳", href: "/dashboard/cameras", icon: Cctv, module: "cameras" },
    ],
  },
  {
    title: "باشگاه مشتریان (CRM)",
    items: [
      { label: "مشتریان باشگاه", href: "/customers", icon: Users, module: "customers" },
      { label: "ثبت خدمات بازی", href: "/games", icon: Gamepad2, module: "games" },
      { label: "بدهی مشتریان", href: "/debts", icon: CreditCard, module: "customer_debts" },
      { label: "پنل پیامکی", href: "/sms", icon: MessageSquare, module: "sms" },
    ],
  },
  {
    title: "ایستگاه‌های گیم‌نت",
    items: [
      { label: "ایستگاه PC", href: "/gamenet/pc", icon: Monitor, module: "games" },
      { label: "ایستگاه PS5", href: "/gamenet/ps5", icon: Gamepad2, module: "games" },
      { label: "ایستگاه VR", href: "/gamenet/vr", icon: Headset, module: "games" },
    ],
  },
  {
    title: "فروشگاه و انبار",
    items: [
      { label: "فروش محصولات (POS)", href: "/pos", icon: ShoppingCart, module: "pos" },
      { label: "اپلیکیشن مشتری", href: "/store", icon: Smartphone, module: "pos" },
      { label: "آرشیو فاکتورها", href: "/invoices", icon: Receipt, module: "invoices" },
      { label: "مدیریت محصولات", href: "/products", icon: Package, module: "products" },
      { label: "انبار و انتقال کالا", href: "/inventory", icon: Warehouse, module: "inventory" },
      { label: "خرید و تأمین کالا", href: "/purchases", icon: Archive, module: "purchases" },
      { label: "تأمین‌کنندگان", href: "/suppliers", icon: Truck, module: "suppliers" },
    ],
  },
  {
    title: "مالی و حسابداری",
    items: [
      { label: "حسابداری و دفاتر کل", href: "/accounting", icon: Calculator, module: "accounting" },
      { label: "ثبت هزینه‌ها", href: "/expenses", icon: Wallet, module: "expenses" },
      { label: "بستن صندوق شیفت", href: "/shifts", icon: Lock, module: "shifts" },
      { label: "گزارش‌های جامع", href: "/reports", icon: BarChart3, module: "reports" },
    ],
  },
  {
    title: "امنیت و مدیریت",
    items: [
      { label: "کاربران و دسترسی‌ها", href: "/users", icon: ShieldCheck, module: "users" },
      { label: "دوربین‌های مدار بسته", href: "/cameras", icon: Cctv, module: "cameras" },
      { label: "عملکرد پرسنل", href: "/staff-performance", icon: Activity, module: "staff_performance" },
      { label: "بایگانی حذف‌شده‌ها", href: "/archive", icon: Trash2, module: "archive" },
      { label: "بک‌آپ و بازیابی اطلاعات", href: "/backup", icon: Database, module: "backup" },
      { label: "اعلان‌ها و هشدارها", href: "/notifications", icon: Bell, module: "notifications" },
      { label: "گزارش تغییرات (Audit)", href: "/audit-logs", icon: History, module: "audit_logs" },
      { label: "تنظیمات سیستم", href: "/settings", icon: Settings, module: "settings" },
    ],
  },
];

interface QuickSearchHit {
  type: "customer" | "product" | "invoice" | "game";
  id: number;
  title: string;
  subtitle: string;
  href: string;
}

interface NotifItem {
  id: number;
  title: string;
  message: string;
  severity: string;
  isRead: boolean;
  createdAt: string;
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const { user, loading, can, unreadNotifications, theme, setTheme, logout } = useAuth();
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  // Quick search
  const [searchQ, setSearchQ] = useState("");
  const [searchHits, setSearchHits] = useState<QuickSearchHit[]>([]);
  const [searchOpen, setSearchOpen] = useState(false);
  const searchRef = useRef<HTMLDivElement>(null);

  // Notification dropdown
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifs, setNotifs] = useState<NotifItem[]>([]);
  const notifRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (searchRef.current && !searchRef.current.contains(e.target as Node)) {
        setSearchOpen(false);
      }
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  useEffect(() => {
    if (searchQ.trim().length < 2) {
      setSearchHits([]);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(searchQ)}`);
        if (res.ok) {
          const data = await res.json();
          setSearchHits(data.results ?? []);
          setSearchOpen(true);
        }
      } catch {
        // ignore
      }
    }, 220);
    return () => clearTimeout(timer);
  }, [searchQ]);

  const openNotifications = async () => {
    setNotifOpen((o) => !o);
    try {
      const res = await fetch("/api/notifications?refresh=1");
      if (res.ok) {
        const data = await res.json();
        setNotifs((data.notifications ?? []).slice(0, 8));
      }
    } catch {
      // ignore
    }
  };

  if (loading || !user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--bg-primary)]">
        <div className="flex flex-col items-center gap-3">
          <BrandLogo size="lg" />
          <p className="text-xs text-[var(--text-secondary)]">در حال بارگذاری سیستم...</p>
        </div>
      </div>
    );
  }

  const cycleTheme = () => {
    if (theme === "dark-red") setTheme("dark-carbon");
    else if (theme === "dark-carbon") setTheme("light");
    else setTheme("dark-red");
  };

  const sidebarContent = (isMobile: boolean) => (
    <div className="flex h-full flex-col bg-[var(--bg-secondary)] border-l border-[var(--border-subtle)]">
      <div className="flex h-16 items-center justify-between border-b border-[var(--border-subtle)] px-4">
        <Link href="/dashboard" onClick={() => setMobileOpen(false)}>
          <BrandLogo collapsed={!isMobile && collapsed} />
        </Link>
        {isMobile ? (
          <button
            onClick={() => setMobileOpen(false)}
            className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)]"
          >
            <X className="h-5 w-5" />
          </button>
        ) : (
          <button
            onClick={() => setCollapsed((c) => !c)}
            title={collapsed ? "باز کردن منو" : "جمع کردن منو"}
            className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-red-400"
          >
            {collapsed ? (
              <ChevronLeft className="h-4 w-4" />
            ) : (
              <ChevronRight className="h-4 w-4" />
            )}
          </button>
        )}
      </div>

      <nav className="flex-1 space-y-4 overflow-y-auto px-2.5 py-4">
        {NAV_GROUPS.map((group) => {
          const visibleItems = group.items.filter((it) => can(it.module, "view"));
          if (visibleItems.length === 0) return null;
          return (
            <div key={group.title} className="space-y-1">
              {(!collapsed || isMobile) && (
                <div className="px-2.5 text-[10px] font-bold tracking-wide text-[var(--text-secondary)] uppercase">
                  {group.title}
                </div>
              )}
              {visibleItems.map((item) => {
                const active =
                  pathname === item.href ||
                  (item.href !== "/dashboard" && pathname.startsWith(item.href + "/"));
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMobileOpen(false)}
                    title={collapsed && !isMobile ? item.label : undefined}
                    className={`flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-xs font-medium transition ${
                      active
                        ? "bg-red-600 text-white shadow-[0_4px_16px_rgba(220,38,38,0.35)]"
                        : "text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    <Icon className={`h-4 w-4 shrink-0 ${active ? "text-white" : ""}`} />
                    {(!collapsed || isMobile) && (
                      <span className="truncate">{item.label}</span>
                    )}
                  </Link>
                );
              })}
            </div>
          );
        })}
      </nav>

      <div className="border-t border-[var(--border-subtle)] p-3">
        {(!collapsed || isMobile) && (
          <div className="mb-2.5 rounded-xl bg-[var(--bg-elevated)] px-3 py-2">
            <div className="text-xs font-bold text-[var(--text-primary)] truncate">
              {user.fullName || user.username}
            </div>
            <div className="text-[10px] text-red-400 truncate">{user.roleNameFa}</div>
          </div>
        )}
        <button
          onClick={logout}
          className="flex w-full items-center justify-center gap-2 rounded-xl border border-red-600/30 bg-red-600/10 px-3 py-2 text-xs font-bold text-red-400 transition hover:bg-red-600 hover:text-white"
        >
          <LogOut className="h-4 w-4 shrink-0" />
          {(!collapsed || isMobile) && <span>خروج از حساب</span>}
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-[var(--bg-primary)] text-[var(--text-primary)]">
      {/* Desktop Sidebar */}
      <aside
        className={`no-print hidden shrink-0 transition-all duration-200 lg:block ${
          collapsed ? "w-[74px]" : "w-64"
        }`}
      >
        <div className="sticky top-0 h-screen">{sidebarContent(false)}</div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="no-print fixed inset-0 z-50 flex lg:hidden">
          <div className="w-68 max-w-[85vw] h-full">{sidebarContent(true)}</div>
          <div
            className="flex-1 bg-black/70 backdrop-blur-sm"
            onClick={() => setMobileOpen(false)}
          />
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Header */}
        <header className="no-print sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-b border-[var(--border-subtle)] bg-[var(--bg-secondary)]/90 px-4 backdrop-blur-md">
          <div className="flex items-center gap-3 flex-1 min-w-0">
            <button
              onClick={() => setMobileOpen(true)}
              className="rounded-xl border border-[var(--border-subtle)] p-2 text-[var(--text-primary)] lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>

            {/* Quick Global Search */}
            <div ref={searchRef} className="relative w-full max-w-md">
              <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-secondary)]" />
              <input
                type="text"
                value={searchQ}
                onFocus={() => searchHits.length > 0 && setSearchOpen(true)}
                onChange={(e) => setSearchQ(e.target.value)}
                placeholder="جستجوی سریع مشتری، تلفن، محصول، فاکتور..."
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] py-2 pr-9 pl-3 text-xs text-[var(--text-primary)] outline-none transition focus:border-red-500"
              />
              {searchOpen && searchHits.length > 0 && (
                <div className="absolute right-0 top-full z-40 mt-1.5 w-full rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-1.5 shadow-2xl max-h-80 overflow-y-auto">
                  {searchHits.map((hit) => (
                    <Link
                      key={`${hit.type}-${hit.id}`}
                      href={hit.href}
                      onClick={() => {
                        setSearchOpen(false);
                        setSearchQ("");
                      }}
                      className="flex flex-col rounded-xl px-3 py-2 transition hover:bg-[var(--bg-elevated)]"
                    >
                      <span className="text-xs font-bold text-[var(--text-primary)]">
                        {hit.title}
                      </span>
                      <span className="text-[10px] text-[var(--text-secondary)]">
                        {toPersianDigits(hit.subtitle)}
                      </span>
                    </Link>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="hidden md:flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-1.5 text-xs text-[var(--text-secondary)]">
              <FileText className="h-3.5 w-3.5 text-red-500" />
              <span>امروز: {formatJalaliDateLong(new Date())}</span>
            </div>

            <button
              onClick={cycleTheme}
              title="تغییر پوسته ظاهری"
              className="flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-2.5 py-2 text-xs text-[var(--text-secondary)] hover:border-red-500/50 hover:text-[var(--text-primary)]"
            >
              <Palette className="h-4 w-4 text-red-500" />
              <span className="hidden sm:inline">
                {theme === "dark-red"
                  ? "دارک قرمز"
                  : theme === "dark-carbon"
                  ? "کربن"
                  : "روشن"}
              </span>
            </button>

            <div ref={notifRef} className="relative">
              <button
                onClick={openNotifications}
                className="relative rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] p-2 text-[var(--text-secondary)] hover:border-red-500/50 hover:text-[var(--text-primary)]"
              >
                <Bell className="h-4 w-4" />
                {unreadNotifications > 0 && (
                  <span className="absolute -top-1 -left-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-bold text-white">
                    {toPersianDigits(unreadNotifications)}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute left-0 top-full z-40 mt-1.5 w-80 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-3 shadow-2xl">
                  <div className="mb-2 flex items-center justify-between border-b border-[var(--border-subtle)] pb-2">
                    <span className="text-xs font-bold">اعلان‌ها و هشدارهای سیستم</span>
                    <Link
                      href="/notifications"
                      onClick={() => setNotifOpen(false)}
                      className="text-[11px] text-red-400 hover:underline"
                    >
                      مشاهده همه
                    </Link>
                  </div>
                  <div className="space-y-2 max-h-72 overflow-y-auto">
                    {notifs.length === 0 ? (
                      <div className="py-4 text-center text-xs text-[var(--text-secondary)]">
                        اعلان جدیدی وجود ندارد.
                      </div>
                    ) : (
                      notifs.map((n) => (
                        <div
                          key={n.id}
                          className={`rounded-xl border p-2 text-xs ${
                            n.isRead
                              ? "border-[var(--border-subtle)] bg-[var(--bg-primary)]/50 opacity-75"
                              : "border-red-600/30 bg-red-600/5"
                          }`}
                        >
                          <div className="font-bold text-[var(--text-primary)]">{n.title}</div>
                          <div className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
                            {toPersianDigits(n.message)}
                          </div>
                          <div className="mt-1 text-[10px] text-zinc-500">
                            {formatJalaliDateTime(n.createdAt)}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6">{children}</main>
      </div>
    </div>
  );
}
