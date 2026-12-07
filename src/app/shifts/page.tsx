"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowLeftRight,
  CheckCircle2,
  Eye,
  Lock,
  Play,
  Printer,
  X,
} from "lucide-react";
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

interface ShiftSnapshot {
  counts?: {
    gameSessions?: number;
    invoices?: number;
    payments?: number;
    refunds?: number;
    expenses?: number;
    newCustomers?: number;
    transfers?: number;
  };
  cashBreakdown?: {
    fromGames?: number;
    fromStore?: number;
    fromDebts?: number;
    fromManualIncome?: number;
    cashExpenses?: number;
    supplierCashOut?: number;
    refundsOutCash?: number;
    transfersNet?: number;
  };
  totals?: {
    allExpensesTotal?: number;
    manualIncomeTotal?: number;
    totalSales?: number;
    totalCollected?: number;
  };
  recentItems?: {
    games?: Array<{
      number: string;
      gameName: string;
      customer: string;
      finalAmount: number;
      paidAmount: number;
      remainingAmount: number;
      staff: string;
    }>;
    invoices?: Array<{
      number: string;
      customer: string;
      finalAmount: number;
      paidAmount: number;
      remainingDebt: number;
      staff: string;
    }>;
    expenses?: Array<{
      number: string;
      title: string;
      amount: number;
      account: string;
      staff: string;
    }>;
    payments?: Array<{
      number: string;
      customer: string;
      method: string;
      targetType: string;
      amount: number;
      isRefund: boolean;
      staff: string;
    }>;
    transfers?: Array<{
      number: string;
      product: string;
      quantity: number;
      staff: string;
    }>;
  };
}

interface OpenShiftSummary {
  id: number;
  shiftNumber: string;
  cashAccountName: string;
  openedByName: string;
  openedAt: string;
  openingBalance: number;
  cashInTotal: number;
  posInTotal: number;
  cardInTotal: number;
  gameSalesTotal: number;
  storeSalesTotal: number;
  discountsTotal: number;
  debtsCreatedTotal: number;
  debtSettlementsTotal: number;
  refundsTotal: number;
  paymentsOutTotal: number;
  expensesOutTotal: number;
  transfersNet: number;
  expectedClosingBalance: number;
  summarySnapshot?: ShiftSnapshot;
}

interface ShiftRow {
  id: number;
  shiftNumber: string;
  cashAccountName: string;
  openedByName: string;
  closedByName: string | null;
  handedOverToName: string | null;
  openedAt: string;
  closedAt: string | null;
  openingBalance: number;
  cashInTotal: number;
  posInTotal: number;
  cardInTotal: number;
  gameSalesTotal: number;
  storeSalesTotal: number;
  discountsTotal: number;
  debtsCreatedTotal: number;
  debtSettlementsTotal: number;
  refundsTotal: number;
  paymentsOutTotal: number;
  expensesOutTotal: number;
  transfersNet: number;
  expectedClosingBalance: number;
  actualClosingBalance: number | null;
  discrepancy: number | null;
  discrepancyReason: string | null;
  summarySnapshot?: ShiftSnapshot;
  status: string;
  notes: string | null;
}

interface StaffOption {
  id: number;
  username: string;
  fullName: string | null;
}

export default function ShiftsPage() {
  const { can, settings, toast } = useAuth();
  const unit = settings.currency_unit || "تومان";

  const [openShift, setOpenShift] = useState<OpenShiftSummary | null>(null);
  const [shifts, setShifts] = useState<ShiftRow[]>([]);
  const [staffUsers, setStaffUsers] = useState<StaffOption[]>([]);
  const [openingInput, setOpeningInput] = useState("0");

  // Close / Shift Handover form
  const [actualClosing, setActualClosing] = useState("");
  const [discrepancyReason, setDiscrepancyReason] = useState("");
  const [handedOverToUserId, setHandedOverToUserId] = useState("");
  const [openNextShift, setOpenNextShift] = useState(true);
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // Full Shift Report Modal
  const [reportShift, setReportShift] = useState<ShiftRow | null>(null);

  const loadShifts = useCallback(async () => {
    const res = await fetch("/api/shifts", { cache: "no-store" });
    if (res.ok) {
      const data = await res.json();
      setOpenShift(data.openShift ?? null);
      setShifts(data.shifts ?? []);
      setStaffUsers(data.staffUsers ?? []);
      if (data.defaultCashAccount && !data.openShift) {
        setOpeningInput(String(data.defaultCashAccount.currentBalance));
      }
      if (data.openShift) {
        setActualClosing(String(data.openShift.expectedClosingBalance));
      }
    }
  }, []);

  useEffect(() => {
    loadShifts();
  }, [loadShifts]);

  const handleOpenShift = async () => {
    setSubmitting(true);
    try {
      const res = await fetch("/api/shifts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "open",
          openingBalance: Number(openingInput) || 0,
        }),
      });
      const data = await res.json();
      if (!res.ok) toast(data.error || "خطا", "error");
      else {
        toast(data.message, "success");
        loadShifts();
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleCloseShift = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await fetch("/api/shifts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: openNextShift ? "handover" : "close",
          actualClosingBalance: Number(actualClosing),
          discrepancyReason,
          handedOverToUserId: handedOverToUserId ? Number(handedOverToUserId) : null,
          openNextShift,
          notes,
        }),
      });
      const data = await res.json();
      if (!res.ok) toast(data.error || "خطا در بستن/تغییر شیفت", "error");
      else {
        toast(data.message, "success");
        setDiscrepancyReason("");
        setNotes("");
        setHandedOverToUserId("");
        loadShifts();
      }
    } finally {
      setSubmitting(false);
    }
  };

  const expected = openShift?.expectedClosingBalance ?? 0;
  const actualNum = actualClosing === "" ? expected : Number(actualClosing);
  const diff = actualNum - expected;

  const columns: TableColumn<ShiftRow>[] = [
    {
      key: "shiftNumber",
      header: "شماره شیفت",
      exportValue: (r) => r.shiftNumber,
      render: (r) => (
        <span className="font-mono text-xs text-red-400">
          {toPersianDigits(r.shiftNumber)}
        </span>
      ),
    },
    {
      key: "staff",
      header: "مسئول / تحویل‌گیرنده",
      exportValue: (r) =>
        `${r.openedByName}${r.handedOverToName ? ` -> ${r.handedOverToName}` : ""}`,
      render: (r) => (
        <div className="text-[11px]">
          <div>شروع: {r.openedByName}</div>
          {r.closedByName && <div>بستن: {r.closedByName}</div>}
          {r.handedOverToName && (
            <div className="text-amber-400">تحویل به: {r.handedOverToName}</div>
          )}
        </div>
      ),
    },
    {
      key: "openedAt",
      header: "زمان شروع و پایان",
      exportValue: (r) =>
        `${formatJalaliDateTime(r.openedAt)} تا ${formatJalaliDateTime(r.closedAt)}`,
      render: (r) => (
        <div className="text-[11px]">
          <div>شروع: {formatJalaliDateTime(r.openedAt)}</div>
          <div>پایان: {formatJalaliDateTime(r.closedAt)}</div>
        </div>
      ),
    },
    {
      key: "sales",
      header: "فروش (بازی / فروشگاه / بدهی)",
      exportValue: (r) =>
        `بازی:${r.gameSalesTotal} فروشگاه:${r.storeSalesTotal} بدهی:${r.debtsCreatedTotal}`,
      render: (r) => (
        <div className="text-[11px]">
          <div>بازی: {formatToman(r.gameSalesTotal, unit)}</div>
          <div>فروشگاه: {formatToman(r.storeSalesTotal, unit)}</div>
          {r.debtsCreatedTotal > 0 && (
            <div className="text-amber-400">
              بدهی جدید: {formatToman(r.debtsCreatedTotal, unit)}
            </div>
          )}
        </div>
      ),
    },
    {
      key: "totals",
      header: "نقدی / کارتخوان / کارت‌به‌کارت",
      exportValue: (r) => `${r.cashInTotal} / ${r.posInTotal} / ${r.cardInTotal}`,
      render: (r) => (
        <div className="text-[11px]">
          <div className="font-bold text-emerald-400">
            نقدی: {formatToman(r.cashInTotal, unit)}
          </div>
          <div>کارتخوان: {formatToman(r.posInTotal, unit)}</div>
          <div>کارت‌به‌کارت: {formatToman(r.cardInTotal, unit)}</div>
        </div>
      ),
    },
    {
      key: "expected",
      header: "مورد انتظار / واقعی",
      exportValue: (r) =>
        `انتظار:${r.expectedClosingBalance} واقعی:${r.actualClosingBalance ?? ""}`,
      render: (r) => (
        <div className="text-[11px]">
          <div>انتظار: {formatToman(r.expectedClosingBalance, unit)}</div>
          <div className="font-bold">
            واقعی:{" "}
            {r.actualClosingBalance !== null
              ? formatToman(r.actualClosingBalance, unit)
              : "شیفت باز"}
          </div>
        </div>
      ),
    },
    {
      key: "discrepancy",
      header: "کسری / مازاد صندوق",
      exportValue: (r) => r.discrepancy ?? 0,
      render: (r) =>
        r.status === "open" ? (
          <span className="rounded bg-amber-500/15 px-2 py-0.5 text-xs text-amber-400">
            شیفت باز
          </span>
        ) : (r.discrepancy ?? 0) === 0 ? (
          <span className="rounded bg-emerald-600/15 px-2 py-0.5 text-xs font-bold text-emerald-400">
            تراز کامل (۰)
          </span>
        ) : (
          <div className="text-xs">
            <span className="font-bold text-red-400">
              {(r.discrepancy ?? 0) < 0 ? "کسری: " : "مازاد: "}
              {formatToman(Math.abs(r.discrepancy ?? 0), unit)}
            </span>
            {r.discrepancyReason && (
              <div className="text-[10px] text-[var(--text-secondary)]">
                {r.discrepancyReason}
              </div>
            )}
          </div>
        ),
    },
    {
      key: "actions",
      header: "جزئیات",
      render: (r) => (
        <button
          onClick={() => setReportShift(r)}
          className="flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] px-2.5 py-1.5 text-[11px] font-bold hover:border-red-500/60"
        >
          <Eye className="h-3.5 w-3.5 text-red-400" />
          گزارش کامل
        </button>
      ),
    },
  ];

  const liveSnap = openShift?.summarySnapshot;

  return (
    <AppShell>
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-red-600/15 text-red-500">
              <Lock className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-extrabold">بستن صندوق و ثبت کامل تغییر شیفت</h1>
              <p className="text-xs text-[var(--text-secondary)]">
                ثبت تمام فروش‌های بازی و فروشگاه، جمع نقدی، کارتخوان، بدهی‌ها، تخفیف‌ها، هزینه‌ها، کسری/مازاد صندوق و تحویل به شیفت بعدی
              </p>
            </div>
          </div>
        </div>

        {/* Open / Close & Handover Panel */}
        {can("shifts", "create") && (
          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5">
            {!openShift ? (
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                  <h2 className="text-sm font-extrabold">شروع شیفت جدید صندوق</h2>
                  <p className="mt-1 text-xs text-[var(--text-secondary)]">
                    در حال حاضر شیفت بازی وجود ندارد. با تعیین موجودی اولیه، شیفت جدید را باز کنید.
                  </p>
                </div>
                <div className="flex items-end gap-2">
                  <div>
                    <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                      موجودی اولیه صندوق (تومان)
                    </label>
                    <input
                      type="number"
                      value={openingInput}
                      onChange={(e) => setOpeningInput(e.target.value)}
                      className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-sm font-bold"
                    />
                  </div>
                  <button
                    onClick={handleOpenShift}
                    disabled={submitting}
                    className="flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-emerald-700"
                  >
                    <Play className="h-4 w-4" />
                    باز کردن شیفت
                  </button>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                {/* Left 7 cols: Full Live Breakdown of Everything Registered in This Shift */}
                <div className="lg:col-span-7 space-y-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-2">
                    <span className="text-sm font-extrabold text-red-400">
                      صورت جامع عملیات شیفت {toPersianDigits(openShift.shiftNumber)}
                    </span>
                    <span className="text-[var(--text-secondary)]">
                      مسئول: {openShift.openedByName} | شروع: {formatJalaliDateTime(openShift.openedAt)}
                    </span>
                  </div>

                  {/* Operational Activity Counters */}
                  <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
                    <div className="rounded-xl bg-[var(--bg-primary)] p-2 text-center">
                      <div className="text-[10px] text-[var(--text-secondary)]">سانس بازی</div>
                      <div className="font-extrabold">{formatNumberFa(liveSnap?.counts?.gameSessions ?? 0)}</div>
                    </div>
                    <div className="rounded-xl bg-[var(--bg-primary)] p-2 text-center">
                      <div className="text-[10px] text-[var(--text-secondary)]">فاکتور فروشگاه</div>
                      <div className="font-extrabold">{formatNumberFa(liveSnap?.counts?.invoices ?? 0)}</div>
                    </div>
                    <div className="rounded-xl bg-[var(--bg-primary)] p-2 text-center">
                      <div className="text-[10px] text-[var(--text-secondary)]">پرداخت‌ها</div>
                      <div className="font-extrabold">{formatNumberFa(liveSnap?.counts?.payments ?? 0)}</div>
                    </div>
                    <div className="rounded-xl bg-[var(--bg-primary)] p-2 text-center">
                      <div className="text-[10px] text-[var(--text-secondary)]">هزینه‌ها</div>
                      <div className="font-extrabold">{formatNumberFa(liveSnap?.counts?.expenses ?? 0)}</div>
                    </div>
                    <div className="rounded-xl bg-[var(--bg-primary)] p-2 text-center">
                      <div className="text-[10px] text-[var(--text-secondary)]">مشتری جدید</div>
                      <div className="font-extrabold">{formatNumberFa(liveSnap?.counts?.newCustomers ?? 0)}</div>
                    </div>
                    <div className="rounded-xl bg-[var(--bg-primary)] p-2 text-center">
                      <div className="text-[10px] text-[var(--text-secondary)]">انتقال کالا</div>
                      <div className="font-extrabold">{formatNumberFa(liveSnap?.counts?.transfers ?? 0)}</div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {/* Cash Drawer Calculation */}
                    <div className="space-y-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] p-3">
                      <div className="font-bold text-emerald-400">محاسبه دقیق صندوق نقدی:</div>
                      <div className="flex justify-between">
                        <span>موجودی اولیه صندوق</span>
                        <span className="font-bold">{formatToman(openShift.openingBalance, unit)}</span>
                      </div>
                      <div className="flex justify-between text-emerald-400">
                        <span>+ جمع دریافتی نقدی کل</span>
                        <span className="font-bold">{formatToman(openShift.cashInTotal, unit)}</span>
                      </div>
                      <div className="pr-3 text-[10px] text-[var(--text-secondary)] space-y-0.5">
                        <div className="flex justify-between">
                          <span>• نقدی خدمات بازی:</span>
                          <span>{formatToman(liveSnap?.cashBreakdown?.fromGames ?? 0, unit)}</span>
                        </div>
                        <div className="flex justify-between">
                          <span>• نقدی فروش فروشگاه:</span>
                          <span>{formatToman(liveSnap?.cashBreakdown?.fromStore ?? 0, unit)}</span>
                        </div>
                        <div className="flex justify-between">
                          <span>• نقدی تسویه بدهی‌ها:</span>
                          <span>{formatToman(liveSnap?.cashBreakdown?.fromDebts ?? 0, unit)}</span>
                        </div>
                        <div className="flex justify-between">
                          <span>• نقدی سایر درآمدها:</span>
                          <span>{formatToman(liveSnap?.cashBreakdown?.fromManualIncome ?? 0, unit)}</span>
                        </div>
                      </div>
                      <div className="flex justify-between text-red-400">
                        <span>- پرداختی‌ها و استرداد نقدی</span>
                        <span>({formatToman(openShift.paymentsOutTotal, unit)})</span>
                      </div>
                      <div className="flex justify-between text-red-400">
                        <span>- هزینه‌های نقدی صندوق</span>
                        <span>({formatToman(openShift.expensesOutTotal, unit)})</span>
                      </div>
                      <div className="flex justify-between">
                        <span>خالص انتقالات صندوق</span>
                        <span>{formatToman(openShift.transfersNet, unit)}</span>
                      </div>
                      <div className="flex justify-between border-t border-[var(--border-subtle)] pt-1.5 text-sm font-extrabold">
                        <span>موجودی مورد انتظار نقدی:</span>
                        <span className="text-emerald-400">
                          {formatToman(openShift.expectedClosingBalance, unit)}
                        </span>
                      </div>
                    </div>

                    {/* Non-Cash & Sales & Debts Summary */}
                    <div className="space-y-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] p-3">
                      <div className="font-bold text-red-400">فروش، کارتخوان و بدهی‌های شیفت:</div>
                      <div className="flex justify-between">
                        <span>جمع کل خدمات بازی شیفت</span>
                        <span className="font-bold">{formatToman(openShift.gameSalesTotal, unit)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>جمع کل فروش فروشگاه شیفت</span>
                        <span className="font-bold">{formatToman(openShift.storeSalesTotal, unit)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>دریافتی کارتخوان (POS)</span>
                        <span className="font-bold">{formatToman(openShift.posInTotal, unit)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>دریافتی کارت به کارت</span>
                        <span className="font-bold">{formatToman(openShift.cardInTotal, unit)}</span>
                      </div>
                      <div className="flex justify-between text-amber-400">
                        <span>بدهی‌های جدید ایجادشده</span>
                        <span className="font-bold">{formatToman(openShift.debtsCreatedTotal, unit)}</span>
                      </div>
                      <div className="flex justify-between text-emerald-400">
                        <span>تسویه بدهی‌های قبلی</span>
                        <span className="font-bold">{formatToman(openShift.debtSettlementsTotal, unit)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>تخفیف‌های اعطاشده</span>
                        <span>{formatToman(openShift.discountsTotal, unit)}</span>
                      </div>
                      <div className="flex justify-between text-red-400">
                        <span>مجموع استرداد / برگشتی‌ها</span>
                        <span>{formatToman(openShift.refundsTotal, unit)}</span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Right 5 cols: Close / Handover Form */}
                <form
                  onSubmit={handleCloseShift}
                  className="lg:col-span-5 space-y-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] p-4 h-fit"
                >
                  <div className="flex items-center gap-2">
                    <ArrowLeftRight className="h-4 w-4 text-red-500" />
                    <h3 className="text-sm font-extrabold">ثبت موجودی واقعی و تغییر شیفت</h3>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                      موجودی واقعی شمارش‌شده صندوق نقدی (تومان) *
                    </label>
                    <input
                      type="number"
                      required
                      min={0}
                      value={actualClosing}
                      onChange={(e) => setActualClosing(e.target.value)}
                      className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] px-3 py-2 text-base font-extrabold"
                    />
                  </div>

                  {diff === 0 ? (
                    <div className="flex items-center gap-2 rounded-xl bg-emerald-600/15 p-3 text-xs text-emerald-400">
                      <CheckCircle2 className="h-4 w-4 shrink-0" />
                      <span>موجودی واقعی با محاسبه سیستم کاملاً تراز است (بدون کسری یا مازاد).</span>
                    </div>
                  ) : (
                    <div className="space-y-2 rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-xs">
                      <div className="flex items-center gap-2 font-bold text-red-400">
                        <AlertTriangle className="h-4 w-4 shrink-0" />
                        <span>
                          {diff < 0 ? "کسری صندوق: " : "مازاد صندوق: "}
                          {formatToman(Math.abs(diff), unit)} (ثبت توضیح الزامی است)
                        </span>
                      </div>
                      <textarea
                        required
                        rows={2}
                        value={discrepancyReason}
                        onChange={(e) => setDiscrepancyReason(e.target.value)}
                        placeholder="دلیل کسری یا مازاد صندوق را به صورت دقیق بنویسید..."
                        className="w-full rounded-lg border border-red-500/30 bg-[var(--bg-card)] p-2 text-xs"
                      />
                    </div>
                  )}

                  <div>
                    <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                      پرسنل تحویل‌گیرنده شیفت بعدی (تغییر شیفت)
                    </label>
                    <select
                      value={handedOverToUserId}
                      onChange={(e) => setHandedOverToUserId(e.target.value)}
                      className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] px-3 py-2 text-xs"
                    >
                      <option value="">-- بدون انتخاب / بستن عادی --</option>
                      {staffUsers.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.fullName ? `${u.fullName} (${u.username})` : u.username}
                        </option>
                      ))}
                    </select>
                  </div>

                  <label className="flex items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-2.5 text-xs cursor-pointer">
                    <input
                      type="checkbox"
                      checked={openNextShift}
                      onChange={(e) => setOpenNextShift(e.target.checked)}
                      className="accent-red-600"
                    />
                    <span>
                      تغییر شیفت: بلافاصله شیفت جدید با موجودی واقعی شمارش‌شده باز شود
                    </span>
                  </label>

                  <div>
                    <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                      یادداشت تغییر شیفت / پایان شیفت (اختیاری)
                    </label>
                    <input
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] px-3 py-2 text-xs"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full rounded-xl bg-red-600 py-2.5 text-xs font-bold text-white hover:bg-red-700 disabled:opacity-50"
                  >
                    {submitting
                      ? "در حال ثبت..."
                      : openNextShift
                      ? "ثبت کامل تغییر شیفت و شروع شیفت بعدی"
                      : "بستن صندوق و ثبت گزارش پایان شیفت"}
                  </button>
                </form>
              </div>
            )}
          </div>
        )}

        <DataTable
          data={shifts}
          columns={columns}
          searchPlaceholder="جستجوی شماره شیفت یا نام پرسنل..."
          exportFilename="no1-shifts"
          exportTitle="آرشیو گزارش‌های بستن صندوق و تغییر شیفت"
        />
      </div>

      {/* Detailed Shift Change Report Modal */}
      {reportShift && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="print-container w-full max-w-4xl max-h-[92vh] overflow-y-auto rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-6 shadow-2xl space-y-4">
            <div className="no-print flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
              <h2 className="text-base font-extrabold text-red-400">
                گزارش جامع شیفت {toPersianDigits(reportShift.shiftNumber)}
              </h2>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => window.print()}
                  className="flex items-center gap-1 rounded-xl bg-red-600 px-3 py-1.5 text-xs font-bold text-white"
                >
                  <Printer className="h-3.5 w-3.5" />
                  چاپ گزارش شیفت
                </button>
                <button onClick={() => setReportShift(null)}>
                  <X className="h-5 w-5 text-[var(--text-secondary)]" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 rounded-xl bg-[var(--bg-primary)] p-3 text-xs sm:grid-cols-4">
              <div>مسئول شروع: <strong>{reportShift.openedByName}</strong></div>
              <div>مسئول بستن: <strong>{reportShift.closedByName ?? "—"}</strong></div>
              <div>تحویل به: <strong>{reportShift.handedOverToName ?? "—"}</strong></div>
              <div>زمان: <strong>{formatJalaliDateTime(reportShift.openedAt)}</strong></div>
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
              <div className="rounded-xl border border-[var(--border-subtle)] p-2.5">
                <div className="text-[10px] text-[var(--text-secondary)]">موجودی اولیه</div>
                <div className="font-bold">{formatToman(reportShift.openingBalance, unit)}</div>
              </div>
              <div className="rounded-xl border border-[var(--border-subtle)] p-2.5">
                <div className="text-[10px] text-[var(--text-secondary)]">جمع نقدی دریافتی</div>
                <div className="font-bold text-emerald-400">{formatToman(reportShift.cashInTotal, unit)}</div>
              </div>
              <div className="rounded-xl border border-[var(--border-subtle)] p-2.5">
                <div className="text-[10px] text-[var(--text-secondary)]">کارتخوان + کارت‌به‌کارت</div>
                <div className="font-bold">{formatToman(reportShift.posInTotal + reportShift.cardInTotal, unit)}</div>
              </div>
              <div className="rounded-xl border border-[var(--border-subtle)] p-2.5">
                <div className="text-[10px] text-[var(--text-secondary)]">مغایرت (کسری/مازاد)</div>
                <div className={`font-extrabold ${(reportShift.discrepancy ?? 0) === 0 ? "text-emerald-400" : "text-red-400"}`}>
                  {reportShift.discrepancy === null
                    ? "باز"
                    : reportShift.discrepancy === 0
                    ? "تراز کامل (۰)"
                    : `${reportShift.discrepancy < 0 ? "کسری " : "مازاد "}${formatToman(Math.abs(reportShift.discrepancy), unit)}`}
                </div>
              </div>
            </div>

            {reportShift.summarySnapshot?.recentItems && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 text-xs">
                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] p-3">
                  <div className="mb-2 font-bold text-red-400">
                    تراکنش‌های پرداخت شیفت ({formatNumberFa(reportShift.summarySnapshot.recentItems.payments?.length ?? 0)})
                  </div>
                  <div className="space-y-1 max-h-44 overflow-y-auto">
                    {(reportShift.summarySnapshot.recentItems.payments ?? []).map((p, idx) => (
                      <div key={idx} className="flex justify-between border-b border-[var(--border-subtle)]/40 py-1">
                        <span>
                          {p.customer} ({PAYMENT_METHOD_LABELS[p.method] ?? p.method})
                        </span>
                        <span className={p.isRefund ? "text-red-400" : "text-emerald-400"}>
                          {p.isRefund ? "-" : "+"}
                          {formatToman(p.amount, unit)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] p-3">
                  <div className="mb-2 font-bold text-amber-400">
                    هزینه‌ها و انتقالات ثبت‌شده در شیفت
                  </div>
                  <div className="space-y-1 max-h-44 overflow-y-auto">
                    {(reportShift.summarySnapshot.recentItems.expenses ?? []).map((e, idx) => (
                      <div key={idx} className="flex justify-between border-b border-[var(--border-subtle)]/40 py-1">
                        <span>هزینه: {e.title}</span>
                        <span className="text-red-400">-{formatToman(e.amount, unit)}</span>
                      </div>
                    ))}
                    {(reportShift.summarySnapshot.recentItems.transfers ?? []).map((t, idx) => (
                      <div key={`tr-${idx}`} className="flex justify-between border-b border-[var(--border-subtle)]/40 py-1">
                        <span>انتقال کالا: {t.product}</span>
                        <span>{formatNumberFa(t.quantity)} عدد</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </AppShell>
  );
}
