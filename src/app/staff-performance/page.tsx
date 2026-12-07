"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Activity } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { useAuth } from "@/components/AuthProvider";
import { DataTable, TableColumn } from "@/components/DataTable";
import { JalaliDatePicker } from "@/components/JalaliDatePicker";
import { formatNumberFa, formatToman } from "@/lib/jalali";

interface StaffPerfRow {
  userId: number;
  username: string;
  fullName: string;
  roleNameFa: string;
  customersRegistered: number;
  invoicesCount: number;
  gameSessionsCount: number;
  totalSales: number;
  cashCollected: number;
  posCollected: number;
  cardCollected: number;
  transfersCount: number;
  expensesCount: number;
  modifiedTransactions: number;
  smsSentCount: number;
}

export default function StaffPerformancePage() {
  const { settings } = useAuth();
  const unit = settings.currency_unit || "تومان";

  const [period, setPeriod] = useState("monthly");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [rows, setRows] = useState<StaffPerfRow[]>([]);

  const loadPerf = useCallback(async () => {
    const p = new URLSearchParams({ period });
    if (period === "custom") {
      if (startDate) p.set("startDate", startDate);
      if (endDate) p.set("endDate", endDate);
    }
    const res = await fetch(`/api/staff-performance?${p.toString()}`, {
      cache: "no-store",
    });
    if (res.ok) setRows((await res.json()).performance ?? []);
  }, [period, startDate, endDate]);

  useEffect(() => {
    loadPerf();
  }, [loadPerf]);

  const columns: TableColumn<StaffPerfRow>[] = [
    {
      key: "name",
      header: "نام پرسنل",
      sortable: true,
      sortValue: (r) => r.fullName,
      exportValue: (r) => `${r.fullName} (${r.username})`,
      render: (r) => (
        <div className="text-xs">
          <div className="font-bold">{r.fullName}</div>
          <div className="text-[10px] text-red-400">{r.roleNameFa}</div>
        </div>
      ),
    },
    {
      key: "customers",
      header: "مشتری جدید",
      sortable: true,
      sortValue: (r) => r.customersRegistered,
      exportValue: (r) => r.customersRegistered,
      render: (r) => <span className="text-xs">{formatNumberFa(r.customersRegistered)}</span>,
    },
    {
      key: "docs",
      header: "فاکتور / بازی",
      exportValue: (r) => `${r.invoicesCount} / ${r.gameSessionsCount}`,
      render: (r) => (
        <span className="text-xs">
          {formatNumberFa(r.invoicesCount)} فاکتور | {formatNumberFa(r.gameSessionsCount)} بازی
        </span>
      ),
    },
    {
      key: "totalSales",
      header: "مجموع فروش",
      sortable: true,
      sortValue: (r) => r.totalSales,
      exportValue: (r) => r.totalSales,
      render: (r) => <span className="text-xs font-bold">{formatToman(r.totalSales, unit)}</span>,
    },
    {
      key: "cash",
      header: "دریافت نقدی",
      exportValue: (r) => r.cashCollected,
      render: (r) => (
        <span className="text-xs text-emerald-400">{formatToman(r.cashCollected, unit)}</span>
      ),
    },
    {
      key: "pos",
      header: "دریافت کارتخوان",
      exportValue: (r) => r.posCollected,
      render: (r) => <span className="text-xs">{formatToman(r.posCollected, unit)}</span>,
    },
    {
      key: "card",
      header: "کارت به کارت",
      exportValue: (r) => r.cardCollected,
      render: (r) => <span className="text-xs">{formatToman(r.cardCollected, unit)}</span>,
    },
    {
      key: "ops",
      header: "انتقال / هزینه / اصلاح / پیامک",
      exportValue: (r) =>
        `انتقال:${r.transfersCount} هزینه:${r.expensesCount} اصلاح:${r.modifiedTransactions} پیامک:${r.smsSentCount}`,
      render: (r) => (
        <div className="text-[11px] text-[var(--text-secondary)]">
          انتقال: {formatNumberFa(r.transfersCount)} | هزینه: {formatNumberFa(r.expensesCount)} |
          اصلاح: {formatNumberFa(r.modifiedTransactions)} | پیامک:{" "}
          {formatNumberFa(r.smsSentCount)}
        </div>
      ),
    },
  ];

  return (
    <AppShell>
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-red-600/15 text-red-500">
              <Activity className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-extrabold">گزارش عملکرد پرسنل و کاربران</h1>
              <p className="text-xs text-[var(--text-secondary)]">
                بررسی عملکرد روزانه و ماهانه هر کاربر در ثبت مشتری، فروش، دریافتی‌ها، انتقال کالا و پیامک
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-end justify-between gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-3">
          <div className="flex gap-2">
            {[
              { id: "daily", label: "عملکرد امروز" },
              { id: "monthly", label: "عملکرد این ماه" },
              { id: "all", label: "کل سوابق" },
              { id: "custom", label: "بازه دلخواه" },
            ].map((p) => (
              <button
                key={p.id}
                onClick={() => setPeriod(p.id)}
                className={`rounded-xl px-3 py-1.5 text-xs font-bold ${
                  period === p.id
                    ? "bg-red-600 text-white"
                    : "border border-[var(--border-subtle)] bg-[var(--bg-primary)] text-[var(--text-secondary)]"
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
          {period === "custom" && (
            <div className="flex gap-2">
              <JalaliDatePicker value={startDate} onChange={setStartDate} placeholder="از تاریخ" />
              <JalaliDatePicker value={endDate} onChange={setEndDate} placeholder="تا تاریخ" />
            </div>
          )}
        </div>

        <DataTable
          data={rows}
          columns={columns}
          searchPlaceholder="جستجوی نام پرسنل..."
          exportFilename="no1-staff-performance"
          exportTitle="گزارش عملکرد پرسنل No1 Tech Club"
        />
      </div>
    </AppShell>
  );
}
