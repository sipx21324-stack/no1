"use client";

import React, { useCallback, useEffect, useState } from "react";
import { History } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { DataTable, TableColumn } from "@/components/DataTable";
import { JalaliDatePicker } from "@/components/JalaliDatePicker";
import { formatJalaliDateTime, toPersianDigits } from "@/lib/jalali";

interface AuditRow {
  id: number;
  username: string | null;
  action: string;
  module: string;
  entityType: string | null;
  entityId: string | null;
  ipAddress: string | null;
  description: string;
  createdAt: string;
}

export default function AuditLogsPage() {
  const [logs, setLogs] = useState<AuditRow[]>([]);
  const [modFilter, setModFilter] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");

  const loadLogs = useCallback(async () => {
    const p = new URLSearchParams();
    if (modFilter) p.set("module", modFilter);
    if (startDate) p.set("startDate", startDate);
    if (endDate) p.set("endDate", endDate);
    const res = await fetch(`/api/audit-logs?${p.toString()}`, { cache: "no-store" });
    if (res.ok) setLogs((await res.json()).logs ?? []);
  }, [modFilter, startDate, endDate]);

  useEffect(() => {
    loadLogs();
  }, [loadLogs]);

  const columns: TableColumn<AuditRow>[] = [
    {
      key: "username",
      header: "کاربر",
      sortable: true,
      sortValue: (r) => r.username ?? "",
      exportValue: (r) => r.username ?? "سیستم",
      render: (r) => <span className="font-bold text-xs">{r.username ?? "سیستم"}</span>,
    },
    {
      key: "module",
      header: "بخش",
      exportValue: (r) => r.module,
      render: (r) => (
        <span className="rounded bg-[var(--bg-elevated)] px-2 py-0.5 text-[11px]">
          {r.module}
        </span>
      ),
    },
    {
      key: "action",
      header: "عملیات",
      exportValue: (r) => r.action,
      render: (r) => <span className="font-mono text-[11px] text-red-400">{r.action}</span>,
    },
    {
      key: "description",
      header: "شرح تغییرات",
      exportValue: (r) => r.description,
      render: (r) => <span className="text-xs">{toPersianDigits(r.description)}</span>,
    },
    {
      key: "ip",
      header: "آدرس IP",
      exportValue: (r) => r.ipAddress ?? "",
      render: (r) => <span className="font-mono text-[11px]">{r.ipAddress ?? "—"}</span>,
    },
    {
      key: "createdAt",
      header: "تاریخ و ساعت",
      sortable: true,
      sortValue: (r) => new Date(r.createdAt).getTime(),
      exportValue: (r) => formatJalaliDateTime(r.createdAt),
      render: (r) => <span className="text-xs">{formatJalaliDateTime(r.createdAt)}</span>,
    },
  ];

  return (
    <AppShell>
      <div className="space-y-5">
        <div className="flex items-center gap-2.5">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-red-600/15 text-red-500">
            <History className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-lg font-extrabold">گزارش تغییرات و ممیزی سیستم (Audit Log)</h1>
            <p className="text-xs text-[var(--text-secondary)]">
              ثبت تغییرناپذیر تمام عملیات مالی، انبار، تغییر قیمت، لغو فاکتور و مدیریت کاربران
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-3 sm:grid-cols-3">
          <select
            value={modFilter}
            onChange={(e) => setModFilter(e.target.value)}
            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-xs"
          >
            <option value="">همه بخش‌ها</option>
            <option value="users">کاربران</option>
            <option value="customers">مشتریان</option>
            <option value="games">خدمات بازی</option>
            <option value="customer_debts">بدهی مشتریان</option>
            <option value="products">محصولات</option>
            <option value="inventory">انبار</option>
            <option value="purchases">خرید</option>
            <option value="invoices">فاکتورها</option>
            <option value="accounting">حسابداری</option>
            <option value="expenses">هزینه‌ها</option>
            <option value="shifts">شیفت صندوق</option>
            <option value="sms">پیامک</option>
            <option value="settings">تنظیمات</option>
          </select>
          <JalaliDatePicker value={startDate} onChange={setStartDate} placeholder="از تاریخ" />
          <JalaliDatePicker value={endDate} onChange={setEndDate} placeholder="تا تاریخ" />
        </div>

        <DataTable
          data={logs}
          columns={columns}
          searchPlaceholder="جستجوی کاربر، شرح عملیات یا IP..."
          exportFilename="no1-audit-logs"
          exportTitle="گزارش ممیزی و تغییرات سیستم No1 Tech Club"
        />
      </div>
    </AppShell>
  );
}
