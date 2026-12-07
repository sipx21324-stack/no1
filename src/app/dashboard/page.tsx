"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowUpRight,
  Calculator,
  CreditCard,
  Gamepad2,
  Package,
  RefreshCw,
  ShoppingCart,
  TrendingUp,
  Users,
  Wallet,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { useAuth } from "@/components/AuthProvider";
import { JalaliDatePicker } from "@/components/JalaliDatePicker";
import {
  ComparisonBarChart,
  HorizontalRankChart,
  StackedBarChart,
} from "@/components/Charts";
import { formatNumberFa, formatToman } from "@/lib/jalali";

interface DashboardData {
  crm: {
    totalCustomers: number;
    newCustomersToday: number;
    newCustomersThisMonth: number;
    debtorCustomersCount: number;
    totalCustomerDebt: number;
    totalCustomerPaid: number;
    totalGameSales: number;
    dailyGameIncome: number;
    monthlyGameIncome: number;
  };
  store: {
    activeProductsCount: number;
    centralInventoryValue: number;
    clubInventoryValue: number;
    storeSalesToday: number;
    storeSalesThisMonth: number;
    grossProfit: number;
    storeBuyersDebt: number;
    lowStockCount: number;
    expiringSoonCount: number;
  };
  finance: {
    totalRevenue: number;
    totalExpenses: number;
    netProfit: number;
    cashRegisterBalance: number;
    posReceipts: number;
    cardToCardReceipts: number;
    totalReceivables: number;
    debtSettlementPayments: number;
  };
  charts: {
    dailyRevenueChart: Array<{ label: string; game: number; store: number; total: number }>;
    monthlyRevenueChart: Array<{ label: string; game: number; store: number; total: number }>;
    productSalesChart: Array<{ name: string; sales: number; profit: number; qty: number }>;
    gameSalesChart: Array<{ code: string; name: string; sales: number; count: number }>;
    profitLossChart: Array<{ label: string; value: number; color: string }>;
    customerDebtChart: Array<{ name: string; debt: number }>;
    periodComparisonChart: Array<{ label: string; current: number; previous: number }>;
  };
}

function KpiCard({
  title,
  value,
  sub,
  tone = "default",
  href,
}: {
  title: string;
  value: string;
  sub?: string;
  tone?: "default" | "red" | "emerald" | "amber";
  href?: string;
}) {
  const toneBorder =
    tone === "red"
      ? "border-red-600/35 bg-gradient-to-br from-red-950/25 to-[var(--bg-card)]"
      : tone === "emerald"
      ? "border-emerald-600/35 bg-gradient-to-br from-emerald-950/20 to-[var(--bg-card)]"
      : tone === "amber"
      ? "border-amber-600/35 bg-gradient-to-br from-amber-950/20 to-[var(--bg-card)]"
      : "border-[var(--border-subtle)] bg-[var(--bg-card)]";

  const content = (
    <div
      className={`group rounded-2xl border p-4 transition hover:border-red-500/60 ${toneBorder}`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-[var(--text-secondary)]">{title}</span>
        {href && (
          <ArrowUpRight className="h-3.5 w-3.5 text-[var(--text-secondary)] opacity-60 transition group-hover:text-red-400 group-hover:opacity-100" />
        )}
      </div>
      <div className="mt-2 text-lg font-extrabold text-[var(--text-primary)] truncate">
        {value}
      </div>
      {sub && <div className="mt-1 text-[11px] text-[var(--text-secondary)]">{sub}</div>}
    </div>
  );

  return href ? <Link href={href}>{content}</Link> : content;
}

export default function DashboardPage() {
  const { user, can, settings } = useAuth();
  const unit = settings.currency_unit || "تومان";

  const [range, setRange] = useState("30d");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ range });
      if (range === "custom") {
        if (startDate) params.set("startDate", startDate);
        if (endDate) params.set("endDate", endDate);
      }
      const res = await fetch(`/api/dashboard?${params.toString()}`, {
        cache: "no-store",
      });
      if (res.ok) {
        setData(await res.json());
      }
    } finally {
      setLoading(false);
    }
  }, [range, startDate, endDate]);

  useEffect(() => {
    if (user && !user.mustChangePassword) {
      loadDashboard();
    } else if (user?.mustChangePassword) {
      setLoading(false);
    }
  }, [loadDashboard, user?.id, user?.mustChangePassword]);

  const showCrm =
    user?.roleSlug === "super_admin" ||
    user?.roleSlug === "manager" ||
    can("customers", "view") ||
    can("games", "view");
  const showStore =
    user?.roleSlug === "super_admin" ||
    user?.roleSlug === "manager" ||
    can("products", "view") ||
    can("pos", "view") ||
    can("inventory", "view");
  const showFinance =
    user?.roleSlug === "super_admin" ||
    user?.roleSlug === "manager" ||
    can("accounting", "view");

  return (
    <AppShell>
      <div className="space-y-6">
        {/* Top Welcome & Quick Actions */}
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4">
          <div>
            <h1 className="text-xl font-extrabold text-[var(--text-primary)]">
              داشبورد مدیریتی <span className="text-red-500">NO1 TECH CLUB</span>
            </h1>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              نمای یکپارچه باشگاه مشتریان، بازی، فروشگاه، یخچال و حسابداری مرکزی (بروزرسانی لحظه‌ای از دیتابیس)
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {can("games", "create") && (
              <Link
                href="/games"
                className="flex items-center gap-1.5 rounded-xl bg-red-600 px-3.5 py-2 text-xs font-bold text-white shadow hover:bg-red-700"
              >
                <Gamepad2 className="h-4 w-4" />
                ثبت بازی جدید
              </Link>
            )}
            {can("pos", "create") && (
              <Link
                href="/pos"
                className="flex items-center gap-1.5 rounded-xl border border-red-600/40 bg-red-600/10 px-3.5 py-2 text-xs font-bold text-red-400 hover:bg-red-600/20"
              >
                <ShoppingCart className="h-4 w-4" />
                فروش فروشگاه (POS)
              </Link>
            )}
            {can("customer_debts", "create") && (
              <Link
                href="/debts"
                className="flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3.5 py-2 text-xs font-bold text-[var(--text-primary)] hover:border-red-500/50"
              >
                <CreditCard className="h-4 w-4 text-amber-400" />
                تسویه بدهی‌ها
              </Link>
            )}
            <button
              onClick={loadDashboard}
              className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] p-2 text-[var(--text-secondary)] hover:text-white"
              title="بروزرسانی داده‌ها"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin text-red-500" : ""}`} />
            </button>
          </div>
        </div>

        {/* Time Range Selector for Charts */}
        <div className="flex flex-wrap items-end justify-between gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold text-[var(--text-secondary)]">
              بازه زمانی نمودارها:
            </span>
            {[
              { id: "7d", label: "۷ روز اخیر" },
              { id: "30d", label: "۳۰ روز اخیر" },
              { id: "90d", label: "۹۰ روز اخیر" },
              { id: "this_month", label: "این ماه شمسی" },
              { id: "this_year", label: "امسال" },
              { id: "custom", label: "بازه دلخواه" },
            ].map((opt) => (
              <button
                key={opt.id}
                onClick={() => setRange(opt.id)}
                className={`rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                  range === opt.id
                    ? "bg-red-600 text-white"
                    : "border border-[var(--border-subtle)] bg-[var(--bg-primary)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {range === "custom" && (
            <div className="flex flex-wrap items-center gap-2">
              <JalaliDatePicker
                value={startDate}
                onChange={setStartDate}
                placeholder="از تاریخ شمسی"
                className="w-44"
              />
              <JalaliDatePicker
                value={endDate}
                onChange={setEndDate}
                placeholder="تا تاریخ شمسی"
                className="w-44"
              />
            </div>
          )}
        </div>

        {data && (
          <>
            {/* Section 1: CRM & Game Club KPIs */}
            {showCrm && (
              <section className="space-y-3">
                <div className="flex items-center gap-2">
                  <Users className="h-5 w-5 text-red-500" />
                  <h2 className="text-base font-extrabold text-[var(--text-primary)]">
                    اطلاعات باشگاه مشتریان و خدمات بازی
                  </h2>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
                  <KpiCard
                    title="تعداد کل مشتریان"
                    value={`${formatNumberFa(data.crm.totalCustomers)} نفر`}
                    href="/customers"
                  />
                  <KpiCard
                    title="مشتریان جدید امروز"
                    value={`${formatNumberFa(data.crm.newCustomersToday)} نفر`}
                    sub={`این ماه: ${formatNumberFa(data.crm.newCustomersThisMonth)} نفر`}
                    href="/customers"
                  />
                  <KpiCard
                    title="تعداد مشتریان بدهکار"
                    value={`${formatNumberFa(data.crm.debtorCustomersCount)} نفر`}
                    tone={data.crm.debtorCustomersCount > 0 ? "amber" : "default"}
                    href="/debts"
                  />
                  <KpiCard
                    title="مجموع بدهی مشتریان"
                    value={formatToman(data.crm.totalCustomerDebt, unit)}
                    tone={data.crm.totalCustomerDebt > 0 ? "red" : "default"}
                    href="/debts"
                  />
                  <KpiCard
                    title="مجموع پرداختی مشتریان"
                    value={formatToman(data.crm.totalCustomerPaid, unit)}
                    tone="emerald"
                    href="/customers"
                  />
                  <KpiCard
                    title="مجموع فروش خدمات بازی"
                    value={formatToman(data.crm.totalGameSales, unit)}
                    href="/games"
                  />
                  <KpiCard
                    title="درآمد روزانه بازی"
                    value={formatToman(data.crm.dailyGameIncome, unit)}
                    tone="red"
                    href="/games"
                  />
                  <KpiCard
                    title="درآمد ماهانه بازی"
                    value={formatToman(data.crm.monthlyGameIncome, unit)}
                    href="/games"
                  />
                </div>
              </section>
            )}

            {/* Section 2: Store & Fridge KPIs */}
            {showStore && (
              <section className="space-y-3">
                <div className="flex items-center gap-2">
                  <Package className="h-5 w-5 text-red-500" />
                  <h2 className="text-base font-extrabold text-[var(--text-primary)]">
                    اطلاعات فروشگاه، یخچال و انبارها
                  </h2>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
                  <KpiCard
                    title="تعداد محصولات فعال"
                    value={`${formatNumberFa(data.store.activeProductsCount)} کالا`}
                    href="/products"
                  />
                  <KpiCard
                    title="ارزش موجودی انبار مرکزی"
                    value={formatToman(data.store.centralInventoryValue, unit)}
                    href="/inventory"
                  />
                  <KpiCard
                    title="ارزش موجودی گیم‌کلاب"
                    value={formatToman(data.store.clubInventoryValue, unit)}
                    href="/inventory"
                  />
                  <KpiCard
                    title="فروش امروز فروشگاه"
                    value={formatToman(data.store.storeSalesToday, unit)}
                    tone="red"
                    href="/invoices"
                  />
                  <KpiCard
                    title="فروش این ماه فروشگاه"
                    value={formatToman(data.store.storeSalesThisMonth, unit)}
                    href="/invoices"
                  />
                  <KpiCard
                    title="سود ناخالص فروش کالا"
                    value={formatToman(data.store.grossProfit, unit)}
                    tone="emerald"
                    href="/reports"
                  />
                  <KpiCard
                    title="مجموع بدهی خریداران"
                    value={formatToman(data.store.storeBuyersDebt, unit)}
                    tone={data.store.storeBuyersDebt > 0 ? "amber" : "default"}
                    href="/debts"
                  />
                  <KpiCard
                    title="محصولات کم‌موجودی"
                    value={`${formatNumberFa(data.store.lowStockCount)} قلم`}
                    tone={data.store.lowStockCount > 0 ? "amber" : "default"}
                    href="/products"
                  />
                  <KpiCard
                    title="محصولات نزدیک به انقضا"
                    value={`${formatNumberFa(data.store.expiringSoonCount)} قلم`}
                    tone={data.store.expiringSoonCount > 0 ? "red" : "default"}
                    href="/products"
                  />
                </div>
              </section>
            )}

            {/* Section 3: Central Financial KPIs */}
            {showFinance && (
              <section className="space-y-3">
                <div className="flex items-center gap-2">
                  <Calculator className="h-5 w-5 text-red-500" />
                  <h2 className="text-base font-extrabold text-[var(--text-primary)]">
                    اطلاعات مالی مرکزی و صندوق‌ها
                  </h2>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <KpiCard
                    title="مجموع درآمد کل"
                    value={formatToman(data.finance.totalRevenue, unit)}
                    tone="emerald"
                    href="/accounting"
                  />
                  <KpiCard
                    title="مجموع هزینه‌های عملیاتی"
                    value={formatToman(data.finance.totalExpenses, unit)}
                    tone="red"
                    href="/expenses"
                  />
                  <KpiCard
                    title="سود و زیان خالص"
                    value={formatToman(data.finance.netProfit, unit)}
                    tone={data.finance.netProfit >= 0 ? "emerald" : "red"}
                    href="/accounting"
                  />
                  <KpiCard
                    title="موجودی صندوق نقدی"
                    value={formatToman(data.finance.cashRegisterBalance, unit)}
                    href="/shifts"
                  />
                  <KpiCard
                    title="مجموع دریافتی کارتخوان"
                    value={formatToman(data.finance.posReceipts, unit)}
                    href="/accounting"
                  />
                  <KpiCard
                    title="مجموع دریافتی کارت به کارت"
                    value={formatToman(data.finance.cardToCardReceipts, unit)}
                    href="/accounting"
                  />
                  <KpiCard
                    title="مجموع مطالبات از مشتریان"
                    value={formatToman(data.finance.totalReceivables, unit)}
                    tone={data.finance.totalReceivables > 0 ? "amber" : "default"}
                    href="/debts"
                  />
                  <KpiCard
                    title="مجموع پرداختی‌های تسویه بدهی"
                    value={formatToman(data.finance.debtSettlementPayments, unit)}
                    href="/debts"
                  />
                </div>
              </section>
            )}

            {/* Section 4: All 7 Interactive Charts */}
            <section className="space-y-3">
              <div className="flex items-center gap-2">
                <TrendingUp className="h-5 w-5 text-red-500" />
                <h2 className="text-base font-extrabold text-[var(--text-primary)]">
                  تحلیل و نمودارهای مدیریتی
                </h2>
              </div>

              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                {/* Chart 1: Daily Revenue */}
                <StackedBarChart
                  title="۱. نمودار درآمد روزانه (خدمات بازی + فروشگاه)"
                  data={data.charts.dailyRevenueChart}
                  unit={unit}
                />

                {/* Chart 2: Monthly Revenue */}
                <StackedBarChart
                  title="۲. نمودار درآمد ماهانه (ماه شمسی)"
                  data={data.charts.monthlyRevenueChart}
                  unit={unit}
                />

                {/* Chart 3: Product Sales */}
                <HorizontalRankChart
                  title="۳. نمودار فروش محصولات برتر"
                  items={data.charts.productSalesChart.map((p) => ({
                    label: p.name,
                    value: p.sales,
                    subLabel: `${formatNumberFa(p.qty)} عدد`,
                  }))}
                  accentClass="bg-gradient-to-l from-amber-500 to-orange-500"
                  unit={unit}
                />

                {/* Chart 4: Game Services Sales */}
                <HorizontalRankChart
                  title="۴. نمودار فروش خدمات بازی (به تفکیک ۷ بازی)"
                  items={data.charts.gameSalesChart.map((g) => ({
                    label: g.name,
                    value: g.sales,
                    subLabel: `${formatNumberFa(g.count)} سانس`,
                  }))}
                  accentClass="bg-gradient-to-l from-red-600 to-rose-500"
                  unit={unit}
                />

                {/* Chart 5: Profit & Loss */}
                <HorizontalRankChart
                  title="۵. نمودار سود و زیان دوره انتخابی"
                  items={data.charts.profitLossChart.map((p) => ({
                    label: p.label,
                    value: p.value,
                  }))}
                  accentClass="bg-gradient-to-l from-emerald-500 to-teal-500"
                  unit={unit}
                />

                {/* Chart 6: Customer Debts */}
                <HorizontalRankChart
                  title="۶. نمودار بدهی مشتریان (بیشترین بدهکاران)"
                  items={data.charts.customerDebtChart.map((d) => ({
                    label: d.name,
                    value: d.debt,
                  }))}
                  accentClass="bg-gradient-to-l from-red-700 to-red-500"
                  unit={unit}
                  emptyText="در حال حاضر هیچ مشتری بدهکاری وجود ندارد."
                />
              </div>

              {/* Chart 7: Period Comparison */}
              <ComparisonBarChart
                title="۷. نمودار مقایسه درآمد دوره‌های مختلف (دوره انتخابی در برابر دوره هم‌عرض قبلی)"
                items={data.charts.periodComparisonChart}
                unit={unit}
              />
            </section>

            {/* Quick System Alerts Banner */}
            {(data.store.lowStockCount > 0 || data.store.expiringSoonCount > 0) && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 text-xs">
                <div className="flex items-center gap-2 text-amber-300">
                  <AlertTriangle className="h-5 w-5 shrink-0" />
                  <span>
                    هشدار انبار: {formatNumberFa(data.store.lowStockCount)} محصول کم‌موجودی و{" "}
                    {formatNumberFa(data.store.expiringSoonCount)} محصول نزدیک به انقضا وجود دارد.
                  </span>
                </div>
                <Link
                  href="/products"
                  className="rounded-xl bg-amber-500 px-3 py-1.5 font-bold text-black hover:bg-amber-400"
                >
                  بررسی محصولات
                </Link>
              </div>
            )}
          </>
        )}
      </div>
    </AppShell>
  );
}
