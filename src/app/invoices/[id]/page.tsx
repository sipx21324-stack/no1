"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { ArrowRight, FileDown, Printer } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { BrandLogo } from "@/components/BrandLogo";
import { PAYMENT_METHOD_LABELS } from "@/lib/accounting";
import {
  formatJalaliDateTime,
  formatNumberFa,
  formatToman,
  toPersianDigits,
} from "@/lib/jalali";

interface InvoiceDetail {
  invoice: {
    id: number;
    invoiceNumber: string;
    isStaffSale: boolean;
    subtotal: number;
    discountAmount: number;
    finalAmount: number;
    paidAmount: number;
    remainingDebt: number;
    status: string;
    cancelReason: string | null;
    notes: string | null;
    sellerName: string;
    invoiceDate: string;
  };
  customer: {
    id: number;
    customerCode: string;
    firstName: string;
    lastName: string;
    phone: string;
  };
  items: Array<{
    id: number;
    productNameSnapshot: string;
    quantity: number;
    unitPriceSnapshot: number;
    lineTotal: number;
  }>;
  payments: Array<{
    id: number;
    paymentNumber: string;
    paymentMethod: string;
    amount: number;
    isRefund: boolean;
    paidAt: string;
  }>;
  clubInfo: Record<string, string>;
}

export default function InvoiceDetailPage() {
  const params = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const [data, setData] = useState<InvoiceDetail | null>(null);

  useEffect(() => {
    fetch(`/api/invoices/${params.id}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        setData(d);
        if (d && searchParams.get("print") === "1") {
          setTimeout(() => window.print(), 350);
        }
      });
  }, [params.id, searchParams]);

  if (!data) {
    return (
      <AppShell>
        <div className="py-12 text-center text-sm text-[var(--text-secondary)]">
          در حال بارگذاری فاکتور...
        </div>
      </AppShell>
    );
  }

  const { invoice, customer, items, payments, clubInfo } = data;
  const unit = clubInfo.currency_unit || "تومان";

  return (
    <AppShell>
      <div className="mx-auto max-w-3xl space-y-4">
        <div className="no-print flex flex-wrap items-center justify-between gap-2">
          <Link
            href="/invoices"
            className="flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] px-3 py-2 text-xs font-bold"
          >
            <ArrowRight className="h-4 w-4" />
            بازگشت به آرشیو فاکتورها
          </Link>

          <div className="flex items-center gap-2">
            <button
              onClick={() => window.print()}
              className="flex items-center gap-1.5 rounded-xl bg-red-600 px-4 py-2 text-xs font-bold text-white shadow hover:bg-red-700"
            >
              <Printer className="h-4 w-4" />
              چاپ فاکتور / ذخیره PDF
            </button>
            <button
              onClick={() => window.print()}
              className="flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] px-3 py-2 text-xs font-bold"
            >
              <FileDown className="h-4 w-4" />
              خروجی PDF
            </button>
          </div>
        </div>

        {/* Printable Invoice Sheet */}
        <div className="print-container rounded-3xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-6 sm:p-8 shadow-xl space-y-6">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--border-subtle)] pb-5">
            <div>
              <BrandLogo size="lg" />
              <div className="mt-2 text-xs text-[var(--text-secondary)]">
                {clubInfo.club_address} | تلفن: {toPersianDigits(clubInfo.club_phone || "")}
              </div>
            </div>

            <div className="text-left text-xs space-y-1">
              <div className="text-sm font-extrabold text-red-500">
                فاکتور فروش #{toPersianDigits(invoice.invoiceNumber)}
              </div>
              <div>تاریخ و ساعت: {formatJalaliDateTime(invoice.invoiceDate)}</div>
              <div>فروشنده: {invoice.sellerName}</div>
              <div>
                وضعیت تعرفه:{" "}
                <strong className={invoice.isStaffSale ? "text-amber-400" : ""}>
                  {invoice.isStaffSale ? "پرسنلی" : "مشتری عادی"}
                </strong>
              </div>
            </div>
          </div>

          {invoice.status === "cancelled" && (
            <div className="rounded-xl border border-red-500 bg-red-500/15 p-3 text-xs font-bold text-red-400">
              این فاکتور لغو شده است — دلیل لغو: {invoice.cancelReason}
            </div>
          )}

          {/* Customer Info */}
          <div className="grid grid-cols-1 gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-primary)]/60 p-4 text-xs sm:grid-cols-3">
            <div>
              نام خریدار:{" "}
              <strong>
                {customer.firstName} {customer.lastName}
              </strong>
            </div>
            <div>شماره تماس: {toPersianDigits(customer.phone)}</div>
            <div>کد اشتراک: {toPersianDigits(customer.customerCode)}</div>
          </div>

          {/* Items Table */}
          <table className="w-full border-collapse text-right text-xs">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]">
                <th className="p-3">#</th>
                <th className="p-3">نام محصول</th>
                <th className="p-3">تعداد</th>
                <th className="p-3">قیمت واحد</th>
                <th className="p-3">جمع ردیف</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {items.map((it, idx) => (
                <tr key={it.id}>
                  <td className="p-3">{toPersianDigits(idx + 1)}</td>
                  <td className="p-3 font-bold">{it.productNameSnapshot}</td>
                  <td className="p-3">{formatNumberFa(it.quantity)}</td>
                  <td className="p-3">{formatToman(it.unitPriceSnapshot, unit)}</td>
                  <td className="p-3 font-bold">{formatToman(it.lineTotal, unit)}</td>
                </tr>
              ))}
            </tbody>
          </table>

          {/* Totals & Payment Methods */}
          <div className="grid grid-cols-1 gap-4 border-t border-[var(--border-subtle)] pt-4 sm:grid-cols-2">
            <div className="space-y-1.5 text-xs">
              <div className="font-bold">جزئیات پرداخت‌ها:</div>
              {payments.map((p) => (
                <div key={p.id} className="flex justify-between text-[var(--text-secondary)]">
                  <span>
                    {PAYMENT_METHOD_LABELS[p.paymentMethod] ?? p.paymentMethod} (
                    {toPersianDigits(p.paymentNumber)})
                  </span>
                  <span className="font-bold">
                    {p.isRefund ? "استرداد " : ""}
                    {formatToman(p.amount, unit)}
                  </span>
                </div>
              ))}
              {invoice.remainingDebt > 0 && (
                <div className="flex justify-between font-bold text-red-400">
                  <span>مانده بدهی ثبت‌شده در حساب مشتری:</span>
                  <span>{formatToman(invoice.remainingDebt, unit)}</span>
                </div>
              )}
              {invoice.notes && (
                <div className="pt-2 text-[11px] text-[var(--text-secondary)]">
                  توضیحات: {invoice.notes}
                </div>
              )}
            </div>

            <div className="space-y-2 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-primary)]/60 p-4 text-xs">
              <div className="flex justify-between">
                <span>جمع کل اقلام:</span>
                <span>{formatToman(invoice.subtotal, unit)}</span>
              </div>
              <div className="flex justify-between">
                <span>تخفیف:</span>
                <span>{formatToman(invoice.discountAmount, unit)}</span>
              </div>
              <div className="flex justify-between border-t border-[var(--border-subtle)] pt-2 text-sm font-extrabold text-red-500">
                <span>مبلغ نهایی فاکتور:</span>
                <span>{formatToman(invoice.finalAmount, unit)}</span>
              </div>
              <div className="flex justify-between text-emerald-400">
                <span>مبلغ پرداخت‌شده:</span>
                <span>{formatToman(invoice.paidAmount, unit)}</span>
              </div>
              <div className="flex justify-between text-red-400">
                <span>مانده بدهی:</span>
                <span>{formatToman(invoice.remainingDebt, unit)}</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
