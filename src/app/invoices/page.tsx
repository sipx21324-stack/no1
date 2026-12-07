"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Eye, Printer, Receipt, Trash2 } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { useAuth } from "@/components/AuthProvider";
import { DataTable, TableColumn } from "@/components/DataTable";
import { JalaliDatePicker } from "@/components/JalaliDatePicker";
import { PAYMENT_METHOD_LABELS } from "@/lib/accounting";
import {
  formatJalaliDateTime,
  formatToman,
  toPersianDigits,
} from "@/lib/jalali";

interface InvoiceRow {
  id: number;
  invoiceNumber: string;
  customerId: number;
  customerName: string;
  customerPhone: string;
  isStaffSale: boolean;
  finalAmount: number;
  paidAmount: number;
  remainingDebt: number;
  status: string;
  sellerName: string;
  invoiceDate: string;
  paymentMethods: string[];
}

export default function InvoicesPage() {
  const { can, settings, toast } = useAuth();
  const unit = settings.currency_unit || "تومان";

  const [invoices, setInvoices] = useState<InvoiceRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("");
  const [status, setStatus] = useState("");

  const loadInvoices = useCallback(async () => {
    setLoading(true);
    try {
      const p = new URLSearchParams();
      if (startDate) p.set("startDate", startDate);
      if (endDate) p.set("endDate", endDate);
      if (paymentMethod) p.set("paymentMethod", paymentMethod);
      if (status) p.set("status", status);
      const res = await fetch(`/api/invoices?${p.toString()}`, { cache: "no-store" });
      if (res.ok) setInvoices((await res.json()).invoices ?? []);
    } finally {
      setLoading(false);
    }
  }, [startDate, endDate, paymentMethod, status]);

  useEffect(() => {
    loadInvoices();
  }, [loadInvoices]);

  const handleCancel = async (inv: InvoiceRow) => {
    const reason = window.prompt(
      `دلیل لغو فاکتور ${inv.invoiceNumber} را وارد کنید (موجودی به گیم‌کلاب برمی‌گردد و سند اصلاحی صادر می‌شود):`
    );
    if (!reason || !reason.trim()) return;
    const res = await fetch(`/api/invoices/${inv.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cancelReason: reason.trim() }),
    });
    const data = await res.json();
    if (!res.ok) {
      toast(data.error || "خطا در لغو فاکتور", "error");
    } else {
      toast(data.message, "success");
      loadInvoices();
    }
  };

  const columns: TableColumn<InvoiceRow>[] = [
    {
      key: "invoiceNumber",
      header: "شماره فاکتور",
      sortable: true,
      sortValue: (r) => r.invoiceNumber,
      exportValue: (r) => r.invoiceNumber,
      render: (r) => (
        <Link
          href={`/invoices/${r.id}`}
          className="font-mono text-xs font-bold text-red-400 hover:underline"
        >
          {toPersianDigits(r.invoiceNumber)}
        </Link>
      ),
    },
    {
      key: "customer",
      header: "مشتری",
      sortable: true,
      sortValue: (r) => r.customerName,
      exportValue: (r) => r.customerName,
      render: (r) => (
        <div className="text-xs">
          <Link href={`/customers/${r.customerId}`} className="font-bold hover:text-red-400">
            {r.customerName}
          </Link>
          {r.isStaffSale && (
            <span className="mr-1.5 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] text-amber-400">
              پرسنل
            </span>
          )}
          <div className="text-[10px] text-[var(--text-secondary)]">
            {toPersianDigits(r.customerPhone)}
          </div>
        </div>
      ),
    },
    {
      key: "date",
      header: "تاریخ و ساعت",
      sortable: true,
      sortValue: (r) => new Date(r.invoiceDate).getTime(),
      exportValue: (r) => formatJalaliDateTime(r.invoiceDate),
      render: (r) => <span className="text-xs">{formatJalaliDateTime(r.invoiceDate)}</span>,
    },
    {
      key: "finalAmount",
      header: "مبلغ نهایی",
      sortable: true,
      sortValue: (r) => r.finalAmount,
      exportValue: (r) => r.finalAmount,
      render: (r) => <span className="text-xs font-bold">{formatToman(r.finalAmount, unit)}</span>,
    },
    {
      key: "methods",
      header: "روش پرداخت",
      exportValue: (r) =>
        r.paymentMethods.map((m) => PAYMENT_METHOD_LABELS[m] ?? m).join(" + "),
      render: (r) => (
        <div className="flex flex-wrap gap-1">
          {r.paymentMethods.map((m) => (
            <span
              key={m}
              className="rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10px]"
            >
              {PAYMENT_METHOD_LABELS[m] ?? m}
            </span>
          ))}
        </div>
      ),
    },
    {
      key: "status",
      header: "وضعیت",
      exportValue: (r) => r.status,
      render: (r) =>
        r.status === "cancelled" ? (
          <span className="rounded bg-zinc-700/40 px-2 py-0.5 text-xs text-zinc-400">
            لغو شده
          </span>
        ) : r.remainingDebt === 0 ? (
          <span className="rounded bg-emerald-600/15 px-2 py-0.5 text-xs font-bold text-emerald-400">
            تسویه‌شده
          </span>
        ) : (
          <span className="rounded bg-red-600/15 px-2 py-0.5 text-xs font-bold text-red-400">
            بدهی: {formatToman(r.remainingDebt, unit)}
          </span>
        ),
    },
    {
      key: "sellerName",
      header: "فروشنده",
      exportValue: (r) => r.sellerName,
      render: (r) => <span className="text-xs">{r.sellerName}</span>,
    },
    {
      key: "actions",
      header: "عملیات",
      render: (r) => (
        <div className="flex items-center gap-1.5">
          <Link
            href={`/invoices/${r.id}`}
            className="rounded-lg border border-[var(--border-subtle)] p-1.5 text-[var(--text-secondary)] hover:text-white"
            title="مشاهده و چاپ فاکتور"
          >
            <Eye className="h-3.5 w-3.5" />
          </Link>
          <Link
            href={`/invoices/${r.id}?print=1`}
            className="rounded-lg border border-[var(--border-subtle)] p-1.5 text-[var(--text-secondary)] hover:text-red-400"
            title="چاپ / PDF"
          >
            <Printer className="h-3.5 w-3.5" />
          </Link>
          {r.status !== "cancelled" && can("invoices", "delete") && (
            <button
              onClick={() => handleCancel(r)}
              className="rounded-lg border border-red-600/30 p-1.5 text-red-400 hover:bg-red-600 hover:text-white"
              title="حذف و انتقال فاکتور به بایگانی (با برگشت موجودی و سند اصلاحی)"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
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
              <Receipt className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-extrabold">آرشیو دائمی فاکتورهای فروش</h1>
              <p className="text-xs text-[var(--text-secondary)]">
                مشاهده، چاپ، PDF و لغو فاکتورها با ثبت دلیل و برگشت موجودی و سند اصلاحی
              </p>
            </div>
          </div>
          <Link
            href="/pos"
            className="rounded-xl bg-red-600 px-4 py-2 text-xs font-bold text-white shadow hover:bg-red-700"
          >
            + صدور فاکتور جدید (POS)
          </Link>
        </div>

        <div className="grid grid-cols-1 gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-3 sm:grid-cols-2 lg:grid-cols-4">
          <JalaliDatePicker value={startDate} onChange={setStartDate} placeholder="از تاریخ" />
          <JalaliDatePicker value={endDate} onChange={setEndDate} placeholder="تا تاریخ" />
          <select
            value={paymentMethod}
            onChange={(e) => setPaymentMethod(e.target.value)}
            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-xs"
          >
            <option value="">همه روش‌های پرداخت</option>
            <option value="cash">نقدی</option>
            <option value="pos">کارتخوان</option>
            <option value="card_to_card">کارت به کارت</option>
            <option value="credit">بدهی</option>
          </select>
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-xs"
          >
            <option value="">همه وضعیت‌ها</option>
            <option value="settled">تسویه‌شده</option>
            <option value="partial">پرداخت ناقص</option>
            <option value="unpaid">بدهکار</option>
            <option value="cancelled">لغوشده</option>
          </select>
        </div>

        <DataTable
          data={invoices}
          columns={columns}
          searchPlaceholder="جستجوی شماره فاکتور، نام مشتری یا شماره تماس..."
          exportFilename="no1-invoices"
          exportTitle="آرشیو فاکتورهای فروش No1 Tech Club"
          emptyMessage={loading ? "در حال بارگذاری..." : "فاکتوری ثبت نشده است."}
        />
      </div>
    </AppShell>
  );
}
