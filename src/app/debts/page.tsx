"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { CheckCircle2, CreditCard, Eye, X } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { useAuth } from "@/components/AuthProvider";
import { DataTable, TableColumn } from "@/components/DataTable";
import { PAYMENT_METHOD_LABELS } from "@/lib/accounting";
import {
  formatJalaliDateTime,
  formatNumberFa,
  formatToman,
  toPersianDigits,
} from "@/lib/jalali";

interface DebtorRow {
  customerId: number;
  customerCode: string;
  firstName: string;
  lastName: string;
  phone: string;
  isStaff: boolean;
  totalDebt: number;
  gameDebt: number;
  storeDebt: number;
  creditBalance: number;
  totalPayments: number;
  debtStartedAt: string | null;
  lastPaymentAt: string | null;
  lastStorePurchaseAt: string | null;
  unsettledCount: number;
  unsettledGameCount: number;
  unsettledInvoiceCount: number;
  status: string;
  unsettledGameSessions: Array<{
    id: number;
    sessionNumber: string;
    gameNameFa: string;
    sessionDate: string;
    finalAmount: number;
    paidAmount: number;
    remainingAmount: number;
  }>;
  unsettledInvoices: Array<{
    id: number;
    invoiceNumber: string;
    invoiceDate: string;
    finalAmount: number;
    paidAmount: number;
    remainingDebt: number;
  }>;
  payments: Array<{
    id: number;
    paymentNumber: string;
    paymentMethod: string;
    amount: number;
    paidAt: string;
    staffName: string;
    notes: string | null;
  }>;
}

export default function DebtsPage() {
  const { can, settings, toast } = useAuth();
  const unit = settings.currency_unit || "تومان";

  const [scope, setScope] = useState<"all" | "game" | "store" | "settled">("all");
  const [debtors, setDebtors] = useState<DebtorRow[]>([]);
  const [loading, setLoading] = useState(true);

  const [selected, setSelected] = useState<DebtorRow | null>(null);
  const [payAmount, setPayAmount] = useState("");
  const [payMethod, setPayMethod] = useState<"cash" | "pos" | "card_to_card">("cash");
  const [allocationMode, setAllocationMode] = useState<"auto" | "specific">("auto");
  const [specificTarget, setSpecificTarget] = useState(""); // "invoice:12" or "game_session:5"
  const [allowOverpayAsCredit, setAllowOverpayAsCredit] = useState(false);
  const [payNotes, setPayNotes] = useState("");
  const [idempotencyKey, setIdempotencyKey] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const loadDebts = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/debts?scope=${scope}`, { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        setDebtors(data.debtors ?? []);
        if (selected) {
          const updated = (data.debtors as DebtorRow[]).find(
            (d) => d.customerId === selected.customerId
          );
          if (updated) setSelected(updated);
        }
      }
    } finally {
      setLoading(false);
    }
  }, [scope]);

  useEffect(() => {
    loadDebts();
  }, [loadDebts]);

  const openDebtorDetail = (row: DebtorRow) => {
    setSelected(row);
    setPayAmount(String(row.totalDebt > 0 ? row.totalDebt : ""));
    setAllocationMode("auto");
    setSpecificTarget("");
    setAllowOverpayAsCredit(false);
    setPayNotes("");
    setIdempotencyKey(`pay-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
  };

  const handleSettle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    setSubmitting(true);
    try {
      let targetType: string | null = null;
      let targetId: number | null = null;
      if (allocationMode === "specific" && specificTarget) {
        const [t, idStr] = specificTarget.split(":");
        targetType = t;
        targetId = Number(idStr);
      }

      const res = await fetch("/api/debts/settle", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customerId: selected.customerId,
          amount: payAmount,
          paymentMethod: payMethod,
          allocationMode,
          targetType,
          targetId,
          allowOverpayAsCredit,
          notes: payNotes,
          idempotencyKey,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast(data.error || "خطا در ثبت تسویه", "error");
      } else {
        toast(data.message, "success");
        setIdempotencyKey(`pay-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
        await loadDebts();
        if (data.newDebt === 0) {
          setSelected(null);
        } else {
          setPayAmount(String(data.newDebt));
        }
      }
    } finally {
      setSubmitting(false);
    }
  };

  const columns: TableColumn<DebtorRow>[] = [
    {
      key: "name",
      header: "نام مشتری",
      sortable: true,
      sortValue: (r) => `${r.firstName} ${r.lastName}`,
      exportValue: (r) => `${r.firstName} ${r.lastName}`,
      render: (r) => (
        <button
          onClick={() => openDebtorDetail(r)}
          className="font-bold text-[var(--text-primary)] hover:text-red-400 hover:underline text-right"
        >
          {r.firstName} {r.lastName}
        </button>
      ),
    },
    {
      key: "phone",
      header: "شماره تماس",
      exportValue: (r) => r.phone,
      render: (r) => <span className="text-xs">{toPersianDigits(r.phone)}</span>,
    },
    {
      key: "totalDebt",
      header: "مجموع بدهی",
      sortable: true,
      sortValue: (r) => r.totalDebt,
      exportValue: (r) => r.totalDebt,
      render: (r) => (
        <span className="text-xs font-extrabold text-red-400">
          {formatToman(r.totalDebt, unit)}
        </span>
      ),
    },
    {
      key: "split",
      header: "تفکیک (بازی / فروشگاه)",
      exportValue: (r) => `بازی: ${r.gameDebt} | فروشگاه: ${r.storeDebt}`,
      render: (r) => (
        <div className="text-[11px] text-[var(--text-secondary)]">
          <div>بازی: {formatToman(r.gameDebt, unit)}</div>
          <div>فروشگاه: {formatToman(r.storeDebt, unit)}</div>
        </div>
      ),
    },
    {
      key: "debtStartedAt",
      header: "تاریخ ایجاد بدهی",
      exportValue: (r) => formatJalaliDateTime(r.debtStartedAt),
      render: (r) => (
        <span className="text-xs">{formatJalaliDateTime(r.debtStartedAt)}</span>
      ),
    },
    {
      key: "lastPaymentAt",
      header: "آخرین پرداخت",
      exportValue: (r) => formatJalaliDateTime(r.lastPaymentAt),
      render: (r) => (
        <span className="text-xs">{formatJalaliDateTime(r.lastPaymentAt)}</span>
      ),
    },
    {
      key: "unsettledCount",
      header: "اسناد تسویه‌نشده",
      sortable: true,
      sortValue: (r) => r.unsettledCount,
      exportValue: (r) => r.unsettledCount,
      render: (r) => (
        <span className="rounded-lg bg-[var(--bg-elevated)] px-2 py-0.5 text-xs font-bold">
          {formatNumberFa(r.unsettledCount)} مورد
        </span>
      ),
    },
    {
      key: "status",
      header: "وضعیت",
      exportValue: (r) => r.status,
      render: (r) =>
        r.totalDebt === 0 ? (
          <span className="rounded-lg bg-emerald-600/15 px-2 py-0.5 text-xs font-bold text-emerald-400">
            تسویه‌شده
          </span>
        ) : (
          <span className="rounded-lg bg-red-600/15 px-2 py-0.5 text-xs font-bold text-red-400">
            بدهکار
          </span>
        ),
    },
    {
      key: "actions",
      header: "عملیات",
      render: (r) => (
        <div className="flex items-center gap-1.5">
          <button
            onClick={() => openDebtorDetail(r)}
            className="flex items-center gap-1 rounded-xl bg-red-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-red-700"
          >
            <CreditCard className="h-3.5 w-3.5" />
            جزئیات و تسویه
          </button>
          <Link
            href={`/customers/${r.customerId}`}
            className="rounded-lg border border-[var(--border-subtle)] p-1.5 text-[var(--text-secondary)] hover:text-white"
            title="پرونده کامل مشتری"
          >
            <Eye className="h-3.5 w-3.5" />
          </Link>
        </div>
      ),
    },
  ];

  const totalDebtSum = debtors.reduce((s, d) => s + d.totalDebt, 0);

  return (
    <AppShell>
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-red-600/15 text-red-500">
              <CreditCard className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-extrabold">مدیریت یکپارچه بدهی مشتریان</h1>
              <p className="text-xs text-[var(--text-secondary)]">
                بدهی خدمات بازی و خریدهای فروشگاه با امکان تسویه کامل یا جزئی
              </p>
            </div>
          </div>

          <div className="rounded-2xl border border-red-600/30 bg-red-600/10 px-4 py-2 text-xs">
            مجموع بدهی‌های نمایش‌داده‌شده:{" "}
            <strong className="text-red-400 text-sm">
              {formatToman(totalDebtSum, unit)}
            </strong>
          </div>
        </div>

        {/* Scope Tabs */}
        <div className="flex flex-wrap gap-2">
          {[
            { id: "all", label: "همه مشتریان بدهکار" },
            { id: "game", label: "بدهی باشگاه بازی" },
            { id: "store", label: "بدهی فروشگاه و یخچال" },
            { id: "settled", label: "مشتریان تسویه‌شده" },
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => setScope(t.id as typeof scope)}
              className={`rounded-xl px-4 py-2 text-xs font-bold transition ${
                scope === t.id
                  ? "bg-red-600 text-white"
                  : "border border-[var(--border-subtle)] bg-[var(--bg-card)] text-[var(--text-secondary)]"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <DataTable
          data={debtors}
          columns={columns}
          searchPlaceholder="جستجوی نام مشتری یا شماره تماس..."
          exportFilename="no1-customer-debts"
          exportTitle="گزارش بدهی مشتریان No1 Tech Club"
          emptyMessage={
            loading ? "در حال بارگذاری..." : "در این بخش مشتری بدهکاری وجود ندارد."
          }
        />
      </div>

      {/* Debt Detail & Settlement Modal */}
      {selected && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-4xl max-h-[92vh] overflow-y-auto rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-6 shadow-2xl">
            <div className="mb-4 flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
              <div>
                <h2 className="text-base font-extrabold">
                  پرونده بدهی: {selected.firstName} {selected.lastName} (
                  {toPersianDigits(selected.phone)})
                </h2>
                <p className="text-xs text-[var(--text-secondary)]">
                  بدهی کل: <strong className="text-red-400">{formatToman(selected.totalDebt, unit)}</strong>{" "}
                  | بازی: {formatToman(selected.gameDebt, unit)} | فروشگاه:{" "}
                  {formatToman(selected.storeDebt, unit)}
                </p>
              </div>
              <button
                onClick={() => setSelected(null)}
                className="rounded-lg p-1 text-[var(--text-secondary)] hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
              {/* Left: Unsettled Items & Past Payments */}
              <div className="space-y-4">
                <div>
                  <h3 className="mb-2 text-xs font-bold text-red-400">
                    فاکتورها و بازی‌های تسویه‌نشده
                  </h3>
                  <div className="space-y-2 max-h-56 overflow-y-auto">
                    {selected.unsettledInvoices.map((inv) => (
                      <div
                        key={`inv-${inv.id}`}
                        className="flex items-center justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] p-2.5 text-xs"
                      >
                        <div>
                          <div className="font-bold">
                            فاکتور فروشگاه {toPersianDigits(inv.invoiceNumber)}
                          </div>
                          <div className="text-[10px] text-[var(--text-secondary)]">
                            {formatJalaliDateTime(inv.invoiceDate)} | کل:{" "}
                            {formatToman(inv.finalAmount, unit)}
                          </div>
                        </div>
                        <div className="text-left">
                          <div className="font-bold text-red-400">
                            مانده: {formatToman(inv.remainingDebt, unit)}
                          </div>
                          <div className="text-[10px] text-emerald-400">
                            پرداختی: {formatToman(inv.paidAmount, unit)}
                          </div>
                        </div>
                      </div>
                    ))}
                    {selected.unsettledGameSessions.map((gs) => (
                      <div
                        key={`gs-${gs.id}`}
                        className="flex items-center justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] p-2.5 text-xs"
                      >
                        <div>
                          <div className="font-bold">
                            بازی {gs.gameNameFa} ({toPersianDigits(gs.sessionNumber)})
                          </div>
                          <div className="text-[10px] text-[var(--text-secondary)]">
                            {formatJalaliDateTime(gs.sessionDate)} | کل:{" "}
                            {formatToman(gs.finalAmount, unit)}
                          </div>
                        </div>
                        <div className="text-left">
                          <div className="font-bold text-red-400">
                            مانده: {formatToman(gs.remainingAmount, unit)}
                          </div>
                          <div className="text-[10px] text-emerald-400">
                            پرداختی: {formatToman(gs.paidAmount, unit)}
                          </div>
                        </div>
                      </div>
                    ))}
                    {selected.unsettledCount === 0 && (
                      <div className="flex items-center gap-2 rounded-xl bg-emerald-500/10 p-3 text-xs text-emerald-400">
                        <CheckCircle2 className="h-4 w-4" />
                        تمام بدهی‌های این مشتری تسویه شده است.
                      </div>
                    )}
                  </div>
                </div>

                <div>
                  <h3 className="mb-2 text-xs font-bold text-[var(--text-secondary)]">
                    پرداخت‌های قبلی ثبت‌شده
                  </h3>
                  <div className="space-y-1.5 max-h-48 overflow-y-auto">
                    {selected.payments.map((p) => (
                      <div
                        key={p.id}
                        className="flex items-center justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] p-2 text-xs"
                      >
                        <div>
                          <span>{toPersianDigits(p.paymentNumber)}</span>
                          <span className="mr-2 text-[10px] text-[var(--text-secondary)]">
                            ({PAYMENT_METHOD_LABELS[p.paymentMethod] ?? p.paymentMethod})
                          </span>
                          <div className="text-[10px] text-[var(--text-secondary)]">
                            {formatJalaliDateTime(p.paidAt)} | {p.staffName}
                          </div>
                        </div>
                        <span className="font-bold text-emerald-400">
                          {formatToman(p.amount, unit)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Right: Settlement Form */}
              {can("customer_debts", "create") && (
                <form
                  onSubmit={handleSettle}
                  className="space-y-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] p-4"
                >
                  <h3 className="text-sm font-extrabold text-red-400">
                    ثبت تراکنش پرداخت بدهی
                  </h3>

                  <div>
                    <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                      مبلغ پرداخت دلخواه (تومان) *
                    </label>
                    <input
                      type="number"
                      required
                      min={1}
                      value={payAmount}
                      onChange={(e) => setPayAmount(e.target.value)}
                      className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] px-3 py-2 text-sm font-bold"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                      روش پرداخت
                    </label>
                    <select
                      value={payMethod}
                      onChange={(e) =>
                        setPayMethod(e.target.value as "cash" | "pos" | "card_to_card")
                      }
                      className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] px-3 py-2 text-sm"
                    >
                      <option value="cash">نقدی</option>
                      <option value="pos">کارتخوان</option>
                      <option value="card_to_card">کارت به کارت</option>
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                      نحوه تخصیص پرداخت
                    </label>
                    <select
                      value={allocationMode}
                      onChange={(e) =>
                        setAllocationMode(e.target.value as "auto" | "specific")
                      }
                      className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] px-3 py-2 text-sm"
                    >
                      <option value="auto">
                        تخصیص خودکار (قدیمی‌ترین بدهی‌های تسویه‌نشده)
                      </option>
                      <option value="specific">تخصیص به یک فاکتور یا بازی مشخص</option>
                    </select>
                  </div>

                  {allocationMode === "specific" && (
                    <div>
                      <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                        انتخاب سند بدهکار
                      </label>
                      <select
                        required
                        value={specificTarget}
                        onChange={(e) => setSpecificTarget(e.target.value)}
                        className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] px-3 py-2 text-xs"
                      >
                        <option value="">-- انتخاب کنید --</option>
                        {selected.unsettledInvoices.map((inv) => (
                          <option key={`i-${inv.id}`} value={`invoice:${inv.id}`}>
                            فاکتور {inv.invoiceNumber} (مانده: {formatToman(inv.remainingDebt, unit)})
                          </option>
                        ))}
                        {selected.unsettledGameSessions.map((gs) => (
                          <option key={`g-${gs.id}`} value={`game_session:${gs.id}`}>
                            بازی {gs.gameNameFa} - {gs.sessionNumber} (مانده:{" "}
                            {formatToman(gs.remainingAmount, unit)})
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={allowOverpayAsCredit}
                      onChange={(e) => setAllowOverpayAsCredit(e.target.checked)}
                      className="accent-red-600"
                    />
                    <span>در صورت پرداخت بیش از بدهی، مازاد به عنوان اعتبار/بستانکاری مشتری ثبت شود</span>
                  </label>

                  <div>
                    <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                      توضیحات
                    </label>
                    <input
                      value={payNotes}
                      onChange={(e) => setPayNotes(e.target.value)}
                      className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] px-3 py-2 text-xs"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full rounded-xl bg-red-600 py-2.5 text-xs font-bold text-white hover:bg-red-700 disabled:opacity-50"
                  >
                    {submitting ? "در حال ثبت..." : "تأیید و ثبت پرداخت مستقل"}
                  </button>
                </form>
              )}
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
