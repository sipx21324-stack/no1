"use client";

import React, { useCallback, useEffect, useState } from "react";
import { ArrowLeftRight, Calculator, Plus, Trash2, Wallet, X } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { useAuth } from "@/components/AuthProvider";
import { JalaliDatePicker } from "@/components/JalaliDatePicker";
import {
  formatJalaliDateTime,
  formatToman,
  toPersianDigits,
} from "@/lib/jalali";

interface AccountingData {
  cashAccounts: Array<{
    id: number;
    code: string;
    nameFa: string;
    accountType: string;
    currentBalance: number;
  }>;
  cashTransactions: Array<{
    id: number;
    transactionNumber: string;
    accountName: string;
    direction: string;
    txType: string;
    amount: number;
    balanceAfter: number;
    description: string;
    txDate: string;
    staffName: string;
  }>;
  manualIncomes: Array<{
    id: number;
    incomeNumber: string;
    title: string;
    category: string;
    amount: number;
    incomeDate: string;
    paymentMethod: string;
    staffName: string;
  }>;
  revenueBreakdown: {
    games: Array<{ code: string; nameFa: string; amount: number }>;
    totalGameRevenue: number;
    totalStoreRevenue: number;
    totalOtherIncome: number;
  };
  profitAndLoss: {
    gameRevenue: number;
    productSalesRevenue: number;
    otherIncome: number;
    totalRevenue: number;
    totalDiscounts: number;
    cogs: number;
    grossProfit: number;
    operatingExpenses: number;
    netProfit: number;
  };
  journals: Array<{
    id: number;
    journalNumber: string;
    journalDate: string;
    description: string;
    isReversal: boolean;
    status: string;
    staffName: string;
    entries: Array<{
      id: number;
      accountCode: string;
      accountName: string;
      debit: number;
      credit: number;
      memo: string | null;
    }>;
  }>;
  trialBalance: Array<{
    accountId: number;
    code: string;
    nameFa: string;
    accountType: string;
    totalDebit: number;
    totalCredit: number;
    balance: number;
  }>;
  balanceSheet: {
    assets: {
      cashAndBank: number;
      accountsReceivable: number;
      inventory: number;
      totalAssets: number;
    };
    liabilities: {
      supplierPayables: number;
      customerCredits: number;
      totalLiabilities: number;
    };
    equity: number;
  };
  cashFlow: {
    operatingInflow: number;
    operatingOutflow: number;
    netOperatingCashFlow: number;
    internalTransfersTotal: number;
  };
  debtors: Array<{
    customerId: number;
    firstName: string;
    lastName: string;
    phone: string;
    currentDebt: number;
  }>;
  creditors: {
    suppliers: Array<{ id: number; name: string; phone: string; payable: number }>;
    customers: Array<{
      customerId: number;
      firstName: string;
      lastName: string;
      creditBalance: number;
    }>;
  };
}

export default function AccountingPage() {
  const { can, settings, toast } = useAuth();
  const unit = settings.currency_unit || "تومان";

  const [period, setPeriod] = useState("monthly");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [tab, setTab] = useState<"pnl" | "journals" | "ledger" | "statements" | "cash_tx">("pnl");
  const [data, setData] = useState<AccountingData | null>(null);

  // Transfer funds modal
  const [transferOpen, setTransferOpen] = useState(false);
  const [fromAcct, setFromAcct] = useState("");
  const [toAcct, setToAcct] = useState("");
  const [transferAmt, setTransferAmt] = useState("");
  const [transferNotes, setTransferNotes] = useState("");

  // Manual income modal
  const [incomeOpen, setIncomeOpen] = useState(false);
  const [incTitle, setIncTitle] = useState("");
  const [incCategory, setIncCategory] = useState("other");
  const [incAmt, setIncAmt] = useState("");
  const [incMethod, setIncMethod] = useState("cash");
  const [incDesc, setIncDesc] = useState("");

  const loadAccounting = useCallback(async () => {
    const p = new URLSearchParams({ period });
    if (period === "custom") {
      if (startDate) p.set("startDate", startDate);
      if (endDate) p.set("endDate", endDate);
    }
    const res = await fetch(`/api/accounting?${p.toString()}`, { cache: "no-store" });
    if (res.ok) {
      const json: AccountingData = await res.json();
      setData(json);
      if (!fromAcct && json.cashAccounts[0]) setFromAcct(String(json.cashAccounts[0].id));
      if (!toAcct && json.cashAccounts[1]) setToAcct(String(json.cashAccounts[1].id));
    }
  }, [period, startDate, endDate]);

  useEffect(() => {
    loadAccounting();
  }, [loadAccounting]);

  const handleTransferFunds = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/accounting", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "transfer_funds",
        fromAccountId: Number(fromAcct),
        toAccountId: Number(toAcct),
        amount: Number(transferAmt),
        notes: transferNotes,
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      toast(json.error || "خطا در انتقال وجه", "error");
    } else {
      toast(json.message, "success");
      setTransferOpen(false);
      setTransferAmt("");
      setTransferNotes("");
      loadAccounting();
    }
  };

  const handleDeleteManualIncome = async (incId: number, num: string) => {
    const reason = window.prompt(
      `حذف درآمد متفرقه ${num} و انتقال به بایگانی حذف‌شده‌ها (سند اصلاحی صادر می‌شود).\nدلیل حذف:`,
      "حذف درآمد متفرقه"
    );
    if (reason === null) return;
    const res = await fetch("/api/accounting", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "delete_manual_income",
        incomeId: incId,
        reason: reason.trim() || "حذف درآمد متفرقه",
      }),
    });
    const json = await res.json();
    if (!res.ok) toast(json.error || "خطا", "error");
    else {
      toast(json.message, "success");
      loadAccounting();
    }
  };

  const handleManualIncome = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/accounting", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "manual_income",
        title: incTitle,
        category: incCategory,
        amount: Number(incAmt),
        paymentMethod: incMethod,
        description: incDesc,
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      toast(json.error || "خطا در ثبت درآمد", "error");
    } else {
      toast(json.message, "success");
      setIncomeOpen(false);
      setIncTitle("");
      setIncAmt("");
      setIncDesc("");
      loadAccounting();
    }
  };

  return (
    <AppShell>
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-red-600/15 text-red-500">
              <Calculator className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-extrabold">سیستم حسابداری و مدیریت مالی مرکزی</h1>
              <p className="text-xs text-[var(--text-secondary)]">
                صندوق‌ها، درآمد تفکیکی، صورت سود و زیان، دفتر روزنامه، دفتر کل، تراز آزمایشی و ترازنامه
              </p>
            </div>
          </div>

          {can("accounting", "create") && (
            <div className="flex flex-wrap gap-2">
              <button
                onClick={() => setTransferOpen(true)}
                className="flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] px-3.5 py-2 text-xs font-bold hover:border-red-500/50"
              >
                <ArrowLeftRight className="h-4 w-4 text-red-500" />
                انتقال وجه بین صندوق‌ها
              </button>
              <button
                onClick={() => setIncomeOpen(true)}
                className="flex items-center gap-1.5 rounded-xl bg-red-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-red-700"
              >
                <Plus className="h-4 w-4" />
                ثبت درآمد دستی
              </button>
            </div>
          )}
        </div>

        {/* Cash Accounts Strip */}
        {data && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {data.cashAccounts.map((ca) => (
              <div
                key={ca.id}
                className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4"
              >
                <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
                  <span>{ca.nameFa}</span>
                  <Wallet className="h-4 w-4 text-red-500" />
                </div>
                <div className="mt-2 text-lg font-extrabold text-emerald-400">
                  {formatToman(ca.currentBalance, unit)}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Period Filter */}
        <div className="flex flex-wrap items-end justify-between gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-3">
          <div className="flex flex-wrap gap-1.5">
            {[
              { id: "daily", label: "امروز" },
              { id: "weekly", label: "هفته جاری" },
              { id: "monthly", label: "ماه جاری" },
              { id: "yearly", label: "سال جاری" },
              { id: "all", label: "کل ادوار" },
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

        {/* Sub-navigation Tabs */}
        <div className="flex flex-wrap gap-2 border-b border-[var(--border-subtle)] pb-2">
          {[
            { id: "pnl", label: "درآمدها و صورت سود و زیان" },
            { id: "journals", label: "دفتر روزنامه (اسناد حسابداری)" },
            { id: "ledger", label: "دفتر کل و تراز آزمایشی" },
            { id: "statements", label: "ترازنامه، جریان نقدی و بدهکاران/بستانکاران" },
            { id: "cash_tx", label: "گزارش دریافت و پرداخت صندوق‌ها" },
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id as typeof tab)}
              className={`rounded-xl px-4 py-2 text-xs font-bold transition ${
                tab === t.id
                  ? "bg-red-600 text-white"
                  : "bg-[var(--bg-card)] text-[var(--text-secondary)]"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {data && tab === "pnl" && (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            {/* Profit & Loss Statement */}
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5 space-y-3">
              <h2 className="text-base font-extrabold text-red-400">صورت سود و زیان</h2>
              <div className="space-y-2 text-xs">
                <div className="flex justify-between py-1">
                  <span>درآمد خدمات بازی</span>
                  <span className="font-bold">
                    {formatToman(data.profitAndLoss.gameRevenue, unit)}
                  </span>
                </div>
                <div className="flex justify-between py-1">
                  <span>درآمد فروش محصولات فروشگاه</span>
                  <span className="font-bold">
                    {formatToman(data.profitAndLoss.productSalesRevenue, unit)}
                  </span>
                </div>
                <div className="flex justify-between py-1">
                  <span>سایر درآمدها</span>
                  <span className="font-bold">
                    {formatToman(data.profitAndLoss.otherIncome, unit)}
                  </span>
                </div>
                <div className="flex justify-between border-t border-[var(--border-subtle)] pt-2 font-bold">
                  <span>مجموع درآمد دوره</span>
                  <span className="text-emerald-400">
                    {formatToman(data.profitAndLoss.totalRevenue, unit)}
                  </span>
                </div>
                <div className="flex justify-between py-1 text-red-400">
                  <span>کسر: بهای تمام‌شده کالای فروش‌رفته (COGS)</span>
                  <span>({formatToman(data.profitAndLoss.cogs, unit)})</span>
                </div>
                <div className="flex justify-between border-t border-[var(--border-subtle)] pt-2 font-bold">
                  <span>سود ناخالص</span>
                  <span>{formatToman(data.profitAndLoss.grossProfit, unit)}</span>
                </div>
                <div className="flex justify-between py-1 text-red-400">
                  <span>کسر: هزینه‌های عملیاتی</span>
                  <span>({formatToman(data.profitAndLoss.operatingExpenses, unit)})</span>
                </div>
                <div className="flex justify-between rounded-xl bg-[var(--bg-elevated)] p-3 text-sm font-extrabold">
                  <span>سود / زیان خالص دوره</span>
                  <span
                    className={
                      data.profitAndLoss.netProfit >= 0
                        ? "text-emerald-400"
                        : "text-red-500"
                    }
                  >
                    {formatToman(data.profitAndLoss.netProfit, unit)}
                  </span>
                </div>
              </div>
            </div>

            {/* Segmented Revenue */}
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5 space-y-3">
              <h2 className="text-base font-extrabold">تفکیک درآمد بخش‌های مجموعه</h2>
              <div className="space-y-2 text-xs">
                {data.revenueBreakdown.games.map((g) => (
                  <div
                    key={g.code}
                    className="flex items-center justify-between rounded-xl bg-[var(--bg-primary)] px-3 py-2"
                  >
                    <span>درآمد {g.nameFa}</span>
                    <span className="font-bold">{formatToman(g.amount, unit)}</span>
                  </div>
                ))}
                <div className="flex items-center justify-between rounded-xl bg-[var(--bg-primary)] px-3 py-2">
                  <span>فروش محصولات فروشگاه</span>
                  <span className="font-bold text-amber-400">
                    {formatToman(data.revenueBreakdown.totalStoreRevenue, unit)}
                  </span>
                </div>
                <div className="flex items-center justify-between rounded-xl bg-[var(--bg-primary)] px-3 py-2">
                  <span>سایر درآمدها</span>
                  <span className="font-bold text-emerald-400">
                    {formatToman(data.revenueBreakdown.totalOtherIncome, unit)}
                  </span>
                </div>
              </div>

              {data.manualIncomes && data.manualIncomes.length > 0 && (
                <div className="mt-4 border-t border-[var(--border-subtle)] pt-3">
                  <div className="mb-2 text-xs font-bold text-[var(--text-secondary)]">
                    لیست درآمدهای دستی ثبت‌شده:
                  </div>
                  <div className="space-y-1.5 max-h-40 overflow-y-auto text-xs">
                    {data.manualIncomes.map((inc) => (
                      <div
                        key={inc.id}
                        className="flex items-center justify-between rounded-xl bg-[var(--bg-primary)] px-3 py-1.5"
                      >
                        <div>
                          <span className="font-bold">{inc.title}</span>{" "}
                          <span className="font-mono text-[10px] text-[var(--text-secondary)]">
                            ({toPersianDigits(inc.incomeNumber)})
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-emerald-400">
                            {formatToman(inc.amount, unit)}
                          </span>
                          {can("accounting", "delete") && (
                            <button
                              type="button"
                              onClick={() => handleDeleteManualIncome(inc.id, inc.incomeNumber)}
                              className="rounded p-1 text-red-400 hover:bg-red-600/20"
                              title="حذف و انتقال به بایگانی"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {data && tab === "journals" && (
          <div className="space-y-3">
            {data.journals.map((j) => (
              <div
                key={j.id}
                className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-2 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-bold text-red-400">
                      {toPersianDigits(j.journalNumber)}
                    </span>
                    <span className="font-bold">{toPersianDigits(j.description)}</span>
                    {j.isReversal && (
                      <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] text-amber-400">
                        سند اصلاحی
                      </span>
                    )}
                    {j.status === "reversed" && (
                      <span className="rounded bg-red-500/20 px-1.5 py-0.5 text-[10px] text-red-400">
                        برگشت‌خورده
                      </span>
                    )}
                  </div>
                  <div className="text-[var(--text-secondary)]">
                    {formatJalaliDateTime(j.journalDate)} | ثبت‌کننده: {j.staffName}
                  </div>
                </div>
                <table className="mt-2 w-full text-right text-xs">
                  <thead>
                    <tr className="text-[10px] text-[var(--text-secondary)]">
                      <th className="py-1">کد حساب</th>
                      <th className="py-1">سرفصل حساب</th>
                      <th className="py-1">شرح ردیف</th>
                      <th className="py-1">بدهکار</th>
                      <th className="py-1">بستانکار</th>
                    </tr>
                  </thead>
                  <tbody>
                    {j.entries.map((e) => (
                      <tr key={e.id} className="border-t border-[var(--border-subtle)]/50">
                        <td className="py-1.5 font-mono">{toPersianDigits(e.accountCode)}</td>
                        <td className="py-1.5 font-bold">{e.accountName}</td>
                        <td className="py-1.5 text-[var(--text-secondary)]">{e.memo}</td>
                        <td className="py-1.5 text-emerald-400">
                          {e.debit > 0 ? formatToman(e.debit, "") : "—"}
                        </td>
                        <td className="py-1.5 text-red-400">
                          {e.credit > 0 ? formatToman(e.credit, "") : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
          </div>
        )}

        {data && tab === "ledger" && (
          <div className="overflow-x-auto rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)]">
            <table className="w-full text-right text-xs">
              <thead className="border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]">
                <tr>
                  <th className="p-3">کد حساب</th>
                  <th className="p-3">نام حساب (دفتر کل)</th>
                  <th className="p-3">نوع حساب</th>
                  <th className="p-3">گردش بدهکار</th>
                  <th className="p-3">گردش بستانکار</th>
                  <th className="p-3">مانده حساب</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {data.trialBalance.map((t) => (
                  <tr key={t.accountId} className="hover:bg-[var(--bg-elevated)]/40">
                    <td className="p-3 font-mono">{toPersianDigits(t.code)}</td>
                    <td className="p-3 font-bold">{t.nameFa}</td>
                    <td className="p-3 text-[var(--text-secondary)]">{t.accountType}</td>
                    <td className="p-3 text-emerald-400">{formatToman(t.totalDebit, unit)}</td>
                    <td className="p-3 text-red-400">{formatToman(t.totalCredit, unit)}</td>
                    <td className="p-3 font-extrabold">{formatToman(t.balance, unit)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {data && tab === "statements" && (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            {/* Balance Sheet */}
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5 space-y-3 text-xs">
              <h2 className="text-base font-extrabold text-red-400">ترازنامه مالی (لحظه‌ای)</h2>
              <div className="space-y-1.5">
                <div className="font-bold text-[var(--text-secondary)]">دارایی‌ها:</div>
                <div className="flex justify-between">
                  <span>موجودی صندوق‌ها و بانک</span>
                  <span>{formatToman(data.balanceSheet.assets.cashAndBank, unit)}</span>
                </div>
                <div className="flex justify-between">
                  <span>حساب‌های دریافتنی (مطالبات از مشتریان)</span>
                  <span>{formatToman(data.balanceSheet.assets.accountsReceivable, unit)}</span>
                </div>
                <div className="flex justify-between">
                  <span>موجودی کالا (انبار مرکزی + گیم‌کلاب)</span>
                  <span>{formatToman(data.balanceSheet.assets.inventory, unit)}</span>
                </div>
                <div className="flex justify-between border-t border-[var(--border-subtle)] pt-1.5 font-extrabold text-emerald-400">
                  <span>جمع دارایی‌ها</span>
                  <span>{formatToman(data.balanceSheet.assets.totalAssets, unit)}</span>
                </div>
              </div>

              <div className="space-y-1.5 pt-2">
                <div className="font-bold text-[var(--text-secondary)]">بدهی‌ها و حقوق مالکانه:</div>
                <div className="flex justify-between">
                  <span>بدهی به تأمین‌کنندگان</span>
                  <span>{formatToman(data.balanceSheet.liabilities.supplierPayables, unit)}</span>
                </div>
                <div className="flex justify-between">
                  <span>بستانکاری و پیش‌دریافت مشتریان</span>
                  <span>{formatToman(data.balanceSheet.liabilities.customerCredits, unit)}</span>
                </div>
                <div className="flex justify-between border-t border-[var(--border-subtle)] pt-1.5 font-bold">
                  <span>حقوق مالکانه و سود انباشته</span>
                  <span>{formatToman(data.balanceSheet.equity, unit)}</span>
                </div>
              </div>
            </div>

            {/* Cash Flow & Debtors/Creditors */}
            <div className="space-y-4">
              <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5 space-y-2 text-xs">
                <h2 className="text-base font-extrabold">گزارش جریان نقدی دوره</h2>
                <div className="flex justify-between">
                  <span>جریان ورودی نقدی عملیاتی</span>
                  <span className="font-bold text-emerald-400">
                    +{formatToman(data.cashFlow.operatingInflow, unit)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>جریان خروجی نقدی عملیاتی</span>
                  <span className="font-bold text-red-400">
                    -{formatToman(data.cashFlow.operatingOutflow, unit)}
                  </span>
                </div>
                <div className="flex justify-between border-t border-[var(--border-subtle)] pt-2 font-extrabold">
                  <span>خالص جریان نقدی</span>
                  <span>{formatToman(data.cashFlow.netOperatingCashFlow, unit)}</span>
                </div>
                <div className="flex justify-between text-[var(--text-secondary)]">
                  <span>انتقالات داخلی بین صندوق‌ها</span>
                  <span>{formatToman(data.cashFlow.internalTransfersTotal, unit)}</span>
                </div>
              </div>

              <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5 space-y-2 text-xs">
                <h2 className="text-sm font-extrabold">خلاصه بدهکاران و بستانکاران</h2>
                <div className="text-[var(--text-secondary)]">
                  تعداد مشتریان بدهکار: {toPersianDigits(data.debtors.length)} نفر | تأمین‌کنندگان بستانکار:{" "}
                  {toPersianDigits(data.creditors.suppliers.length)} مورد
                </div>
              </div>
            </div>
          </div>
        )}

        {data && tab === "cash_tx" && (
          <div className="overflow-x-auto rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)]">
            <table className="w-full text-right text-xs">
              <thead className="border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]">
                <tr>
                  <th className="p-3">شماره</th>
                  <th className="p-3">صندوق / حساب</th>
                  <th className="p-3">جهت</th>
                  <th className="p-3">مبلغ</th>
                  <th className="p-3">مانده پس از تراکنش</th>
                  <th className="p-3">تاریخ</th>
                  <th className="p-3">ثبت‌کننده</th>
                  <th className="p-3">شرح</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {data.cashTransactions.map((ct) => (
                  <tr key={ct.id} className="hover:bg-[var(--bg-elevated)]/40">
                    <td className="p-3 font-mono">{toPersianDigits(ct.transactionNumber)}</td>
                    <td className="p-3 font-bold">{ct.accountName}</td>
                    <td className="p-3">
                      <span
                        className={`rounded px-2 py-0.5 text-[10px] font-bold ${
                          ct.direction === "in"
                            ? "bg-emerald-600/15 text-emerald-400"
                            : "bg-red-600/15 text-red-400"
                        }`}
                      >
                        {ct.direction === "in" ? "ورودی" : "خروجی"}
                      </span>
                    </td>
                    <td className="p-3 font-bold">{formatToman(ct.amount, unit)}</td>
                    <td className="p-3">{formatToman(ct.balanceAfter, unit)}</td>
                    <td className="p-3">{formatJalaliDateTime(ct.txDate)}</td>
                    <td className="p-3">{ct.staffName}</td>
                    <td className="p-3 text-[var(--text-secondary)]">
                      {toPersianDigits(ct.description)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Transfer Funds Modal */}
      {transferOpen && data && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-6">
            <div className="mb-4 flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
              <h3 className="text-base font-extrabold">انتقال وجه بین صندوق‌ها و حساب‌ها</h3>
              <button onClick={() => setTransferOpen(false)}>
                <X className="h-5 w-5 text-[var(--text-secondary)]" />
              </button>
            </div>
            <form onSubmit={handleTransferFunds} className="space-y-3">
              <div>
                <label className="mb-1 block text-xs text-[var(--text-secondary)]">از حساب / صندوق</label>
                <select
                  value={fromAcct}
                  onChange={(e) => setFromAcct(e.target.value)}
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-xs"
                >
                  {data.cashAccounts.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nameFa} (موجودی: {formatToman(c.currentBalance, unit)})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--text-secondary)]">به حساب / صندوق</label>
                <select
                  value={toAcct}
                  onChange={(e) => setToAcct(e.target.value)}
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-xs"
                >
                  {data.cashAccounts.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nameFa}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--text-secondary)]">مبلغ (تومان)</label>
                <input
                  type="number"
                  required
                  min={1}
                  value={transferAmt}
                  onChange={(e) => setTransferAmt(e.target.value)}
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--text-secondary)]">توضیحات</label>
                <input
                  value={transferNotes}
                  onChange={(e) => setTransferNotes(e.target.value)}
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-xs"
                />
              </div>
              <button
                type="submit"
                className="w-full rounded-xl bg-red-600 py-2.5 text-xs font-bold text-white"
              >
                ثبت انتقال وجه
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Manual Income Modal */}
      {incomeOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-6">
            <div className="mb-4 flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
              <h3 className="text-base font-extrabold">ثبت درآمد دستی (سایر درآمدها)</h3>
              <button onClick={() => setIncomeOpen(false)}>
                <X className="h-5 w-5 text-[var(--text-secondary)]" />
              </button>
            </div>
            <form onSubmit={handleManualIncome} className="space-y-3">
              <div>
                <label className="mb-1 block text-xs text-[var(--text-secondary)]">عنوان درآمد *</label>
                <input
                  required
                  value={incTitle}
                  onChange={(e) => setIncTitle(e.target.value)}
                  placeholder="مثلاً ورودی مسابقه هفتگی"
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--text-secondary)]">دسته‌بندی</label>
                <select
                  value={incCategory}
                  onChange={(e) => setIncCategory(e.target.value)}
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-xs"
                >
                  <option value="other">سایر درآمدها</option>
                  <option value="tournament">برگزاری مسابقات</option>
                  <option value="vip_membership">حق عضویت ویژه</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--text-secondary)]">مبلغ (تومان) *</label>
                <input
                  type="number"
                  required
                  min={1}
                  value={incAmt}
                  onChange={(e) => setIncAmt(e.target.value)}
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--text-secondary)]">روش دریافت</label>
                <select
                  value={incMethod}
                  onChange={(e) => setIncMethod(e.target.value)}
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-xs"
                >
                  <option value="cash">نقدی</option>
                  <option value="pos">کارتخوان</option>
                  <option value="card_to_card">کارت به کارت</option>
                  <option value="bank">حساب بانکی</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--text-secondary)]">توضیحات</label>
                <input
                  value={incDesc}
                  onChange={(e) => setIncDesc(e.target.value)}
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-xs"
                />
              </div>
              <button
                type="submit"
                className="w-full rounded-xl bg-red-600 py-2.5 text-xs font-bold text-white"
              >
                ثبت درآمد
              </button>
            </form>
          </div>
        </div>
      )}
    </AppShell>
  );
}
