"use client";

import React, { useCallback, useEffect, useState } from "react";
import { BarChart3 } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { useAuth } from "@/components/AuthProvider";
import { DataTable, TableColumn } from "@/components/DataTable";
import { JalaliDatePicker } from "@/components/JalaliDatePicker";
import { formatToman, toPersianDigits } from "@/lib/jalali";

const REPORT_TYPES = [
  { id: "customers", label: "۱. لیست مشتریان" },
  { id: "customer_payments", label: "۲. گزارش پرداختی مشتریان" },
  { id: "customer_debts", label: "۳. گزارش بدهی مشتریان" },
  { id: "game_sessions", label: "۴. گزارش بازی‌ها" },
  { id: "game_revenue", label: "۵. گزارش درآمد خدمات" },
  { id: "product_sales", label: "۶. گزارش فروش محصولات" },
  { id: "product_purchases", label: "۷. گزارش خرید محصولات" },
  { id: "central_inventory", label: "۸. گزارش موجودی انبار مرکزی" },
  { id: "club_inventory", label: "۹. گزارش موجودی گیم‌کلاب" },
  { id: "inventory_transfers", label: "۱۰. گزارش انتقال کالا" },
  { id: "product_profits", label: "۱۱. گزارش سود محصولات" },
  { id: "staff_purchases", label: "۱۲. گزارش خرید پرسنل" },
  { id: "debt_settlements", label: "۱۳. گزارش تسویه بدهی‌ها" },
  { id: "expenses", label: "۱۴. گزارش هزینه‌ها" },
  { id: "profit_loss", label: "۱۵. گزارش سود و زیان" },
  { id: "staff_performance", label: "۱۶. گزارش عملکرد کاربران و پرسنل" },
  { id: "cash_accounts", label: "۱۷. گزارش صندوق‌ها و حساب‌های بانکی" },
];

export default function ReportsPage() {
  const { settings } = useAuth();
  const unit = settings.currency_unit || "تومان";

  const [reportType, setReportType] = useState("customers");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [title, setTitle] = useState("گزارش جامع");
  const [columns, setColumns] = useState<Array<{ key: string; label: string }>>([]);
  const [rows, setRows] = useState<Array<Record<string, unknown>>>([]);
  const [loading, setLoading] = useState(false);

  const loadReport = useCallback(async () => {
    setLoading(true);
    try {
      const p = new URLSearchParams({ type: reportType });
      if (startDate) p.set("startDate", startDate);
      if (endDate) p.set("endDate", endDate);
      const res = await fetch(`/api/reports?${p.toString()}`, { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        setTitle(data.title ?? "");
        setColumns(data.columns ?? []);
        setRows(data.rows ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, [reportType, startDate, endDate]);

  useEffect(() => {
    loadReport();
  }, [loadReport]);

  const numericMoneyKeys = new Set([
    "gameCharges",
    "storeCharges",
    "totalPayments",
    "currentDebt",
    "amount",
    "totalDebt",
    "totalPaid",
    "finalAmount",
    "paidAmount",
    "remainingAmount",
    "remainingDebt",
    "grossAmount",
    "discounts",
    "netRevenue",
    "paidTotal",
    "debtTotal",
    "cogs",
    "profit",
    "purchasePrice",
    "regularSellPrice",
    "inventoryValue",
    "sellValue",
    "unitProfit",
    "totalRev",
    "totalCogs",
    "totalProfit",
    "totalSales",
    "cashCollected",
    "posCollected",
    "cardCollected",
    "totalIn",
    "totalOut",
    "netPeriod",
    "currentBalance",
  ]);

  const tableCols: TableColumn<Record<string, unknown>>[] = columns.map((c) => ({
    key: c.key,
    header: c.label,
    sortable: true,
    sortValue: (r) => {
      const v = r[c.key];
      return typeof v === "number" ? v : String(v ?? "");
    },
    exportValue: (r) => {
      const v = r[c.key];
      return v === null || v === undefined ? "" : (v as string | number);
    },
    render: (r) => {
      const v = r[c.key];
      if (typeof v === "number") {
        return numericMoneyKeys.has(c.key)
          ? formatToman(v, unit)
          : toPersianDigits(v);
      }
      return <span className="text-xs">{toPersianDigits(String(v ?? "—"))}</span>;
    },
  }));

  return (
    <AppShell>
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-red-600/15 text-red-500">
              <BarChart3 className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-extrabold">مرکز گزارش‌گیری جامع و خروجی Excel / CSV / PDF</h1>
              <p className="text-xs text-[var(--text-secondary)]">
                تمامی ۱۷ گزارش کلیدی مجموعه با رعایت کامل بازه زمانی و فیلترهای انتخاب‌شده
              </p>
            </div>
          </div>
        </div>

        {/* 17 Report Selector Grid */}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
          {REPORT_TYPES.map((rt) => (
            <button
              key={rt.id}
              onClick={() => setReportType(rt.id)}
              className={`rounded-xl border px-3 py-2 text-right text-[11px] font-bold transition ${
                reportType === rt.id
                  ? "border-red-500 bg-red-600 text-white shadow"
                  : "border-[var(--border-subtle)] bg-[var(--bg-card)] text-[var(--text-secondary)] hover:text-white"
              }`}
            >
              {rt.label}
            </button>
          ))}
        </div>

        {/* Date Range Filters */}
        <div className="grid grid-cols-1 gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-3 sm:grid-cols-3 items-center">
          <JalaliDatePicker value={startDate} onChange={setStartDate} placeholder="از تاریخ شمسی" />
          <JalaliDatePicker value={endDate} onChange={setEndDate} placeholder="تا تاریخ شمسی" />
          <div className="text-xs font-extrabold text-red-400">{title}</div>
        </div>

        <DataTable
          data={rows}
          columns={tableCols}
          exportFilename={`no1-report-${reportType}`}
          exportTitle={title}
          exportSubtitle={
            startDate || endDate
              ? `بازه زمانی: ${startDate || "ابتدا"} تا ${endDate || "امروز"}`
              : "همه تاریخ‌ها"
          }
          emptyMessage={loading ? "در حال تهیه گزارش..." : "رکوردی یافت نشد."}
        />
      </div>
    </AppShell>
  );
}
