"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  ArrowRight,
  CreditCard,
  Gamepad2,
  Phone,
  Receipt,
  User,
  Wallet,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { useAuth } from "@/components/AuthProvider";
import { JalaliDatePicker } from "@/components/JalaliDatePicker";
import { PAYMENT_METHOD_LABELS } from "@/lib/accounting";
import {
  formatJalaliDate,
  formatJalaliDateTime,
  formatNumberFa,
  formatToman,
  parseFlexibleDate,
  toPersianDigits,
} from "@/lib/jalali";

interface CustomerProfileData {
  customer: {
    id: number;
    customerCode: string;
    firstName: string;
    lastName: string;
    phone: string;
    birthDate: string | null;
    membershipDate: string;
    referralSource: string | null;
    isStaff: boolean;
    notes: string | null;
  };
  balance: {
    totalGameCharges: number;
    totalStoreCharges: number;
    totalPayments: number;
    totalRefunds: number;
    currentDebt: number;
    creditBalance: number;
    visitCount: number;
    lastVisitAt: string | null;
    lastPaymentAt: string | null;
  };
  gameSessions: Array<{
    id: number;
    sessionNumber: string;
    gameCode: string;
    gameNameFa: string;
    sessionDate: string;
    startTime: string;
    endTime: string;
    durationMinutes: number;
    playerCount: number | null;
    basePrice: number;
    discountAmount: number;
    finalAmount: number;
    paidAmount: number;
    remainingAmount: number;
    status: string;
    staffName: string;
    notes: string | null;
  }>;
  invoices: Array<{
    id: number;
    invoiceNumber: string;
    isStaffSale: boolean;
    subtotal: number;
    discountAmount: number;
    finalAmount: number;
    paidAmount: number;
    remainingDebt: number;
    status: string;
    invoiceDate: string;
    sellerName: string;
    items: Array<{
      id: number;
      productNameSnapshot: string;
      quantity: number;
      unitPriceSnapshot: number;
      lineTotal: number;
    }>;
  }>;
  payments: Array<{
    id: number;
    paymentNumber: string;
    targetType: string;
    paymentMethod: string;
    amount: number;
    isRefund: boolean;
    notes: string | null;
    paidAt: string;
    staffName: string;
  }>;
  ledger: Array<{
    id: number;
    txType: string;
    direction: string;
    amount: number;
    paymentMethod: string | null;
    balanceAfter: number;
    description: string;
    txDate: string;
    staffName: string;
  }>;
}

export default function CustomerProfilePage() {
  const params = useParams<{ id: string }>();
  const { settings, can, toast } = useAuth();
  const unit = settings.currency_unit || "تومان";

  const [data, setData] = useState<CustomerProfileData | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<"games" | "invoices" | "finance">("games");

  // Game history filters
  const [gameFilter, setGameFilter] = useState("");
  const [staffFilter, setStaffFilter] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [minAmount, setMinAmount] = useState("");

  // Quick debt settlement modal
  const [payOpen, setPayOpen] = useState(false);
  const [payAmount, setPayAmount] = useState("");
  const [payMethod, setPayMethod] = useState("cash");
  const [payNotes, setPayNotes] = useState("");
  const [paying, setPaying] = useState(false);

  const loadProfile = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/customers/${params.id}`, { cache: "no-store" });
      if (res.ok) {
        setData(await res.json());
      }
    } finally {
      setLoading(false);
    }
  }, [params.id]);

  useEffect(() => {
    loadProfile();
  }, [loadProfile]);

  const handlePayDebt = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!data) return;
    setPaying(true);
    try {
      const res = await fetch("/api/debts/settle", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customerId: data.customer.id,
          amount: payAmount,
          paymentMethod: payMethod,
          allocationMode: "auto",
          notes: payNotes,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        toast(json.error || "خطا در ثبت پرداخت", "error");
      } else {
        toast(json.message, "success");
        setPayOpen(false);
        setPayAmount("");
        setPayNotes("");
        loadProfile();
      }
    } finally {
      setPaying(false);
    }
  };

  if (loading) {
    return (
      <AppShell>
        <div className="py-12 text-center text-sm text-[var(--text-secondary)]">
          در حال بارگذاری پرونده مشتری...
        </div>
      </AppShell>
    );
  }

  if (!data) {
    return (
      <AppShell>
        <div className="py-12 text-center text-sm text-red-400">مشتری یافت نشد.</div>
      </AppShell>
    );
  }

  const { customer, balance, gameSessions, invoices, payments, ledger } = data;
  const sDate = parseFlexibleDate(startDate, false);
  const eDate = parseFlexibleDate(endDate, true);

  const filteredGames = gameSessions.filter((g) => {
    if (gameFilter && g.gameCode !== gameFilter) return false;
    if (staffFilter && !g.staffName.toLowerCase().includes(staffFilter.toLowerCase()))
      return false;
    const d = new Date(g.sessionDate);
    if (sDate && d < sDate) return false;
    if (eDate && d > eDate) return false;
    if (minAmount && g.finalAmount < Number(minAmount)) return false;
    return true;
  });

  return (
    <AppShell>
      <div className="space-y-5">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4">
          <div className="flex items-center gap-3">
            <Link
              href="/customers"
              className="rounded-xl border border-[var(--border-subtle)] p-2 text-[var(--text-secondary)] hover:text-white"
            >
              <ArrowRight className="h-4 w-4" />
            </Link>
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-red-600/15 text-red-500">
              <User className="h-6 w-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-lg font-extrabold">
                  {customer.firstName} {customer.lastName}
                </h1>
                <span className="rounded-lg bg-[var(--bg-elevated)] px-2 py-0.5 font-mono text-xs font-bold text-red-400">
                  {toPersianDigits(customer.customerCode)}
                </span>
                {customer.isStaff && (
                  <span className="rounded-lg bg-amber-500/15 px-2 py-0.5 text-xs font-bold text-amber-400">
                    پرسنل مجموعه
                  </span>
                )}
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-4 text-xs text-[var(--text-secondary)]">
                <span className="flex items-center gap-1">
                  <Phone className="h-3.5 w-3.5 text-red-400" />
                  {toPersianDigits(customer.phone)}
                </span>
                <span>عضویت: {formatJalaliDate(customer.membershipDate)}</span>
                <span>تعداد مراجعه: {formatNumberFa(balance.visitCount)} بار</span>
                <span>آخرین مراجعه: {formatJalaliDateTime(balance.lastVisitAt)}</span>
              </div>
            </div>
          </div>

          {balance.currentDebt > 0 && can("customer_debts", "create") && (
            <button
              onClick={() => {
                setPayAmount(String(balance.currentDebt));
                setPayOpen(true);
              }}
              className="flex items-center gap-2 rounded-xl bg-red-600 px-4 py-2.5 text-xs font-bold text-white shadow hover:bg-red-700"
            >
              <CreditCard className="h-4 w-4" />
              ثبت پرداخت بدهی
            </button>
          )}
        </div>

        {/* Unified CRM + Store KPI Strip (clickable to jump to tabs!) */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <button
            onClick={() => setTab("games")}
            className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 text-right transition hover:border-red-500/60"
          >
            <div className="text-xs text-[var(--text-secondary)]">مجموع هزینه خدمات بازی</div>
            <div className="mt-1.5 text-base font-extrabold">
              {formatToman(balance.totalGameCharges, unit)}
            </div>
          </button>

          <button
            onClick={() => setTab("invoices")}
            className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 text-right transition hover:border-red-500/60"
          >
            <div className="text-xs text-[var(--text-secondary)]">مجموع خرید فروشگاه و یخچال</div>
            <div className="mt-1.5 text-base font-extrabold">
              {formatToman(balance.totalStoreCharges, unit)}
            </div>
          </button>

          <button
            onClick={() => setTab("finance")}
            className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 text-right transition hover:border-emerald-500/60"
          >
            <div className="text-xs text-[var(--text-secondary)]">مجموع کل پرداخت‌ها</div>
            <div className="mt-1.5 text-base font-extrabold text-emerald-400">
              {formatToman(balance.totalPayments, unit)}
            </div>
          </button>

          <button
            onClick={() => setTab("finance")}
            className="rounded-2xl border border-red-600/30 bg-[var(--bg-card)] p-4 text-right transition hover:border-red-500"
          >
            <div className="text-xs text-[var(--text-secondary)]">مجموع بدهی فعلی</div>
            <div className="mt-1.5 text-base font-extrabold text-red-400">
              {formatToman(balance.currentDebt, unit)}
            </div>
          </button>

          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4">
            <div className="text-xs text-[var(--text-secondary)]">بستانکاری / اعتبار</div>
            <div className="mt-1.5 text-base font-extrabold text-amber-400">
              {formatToman(balance.creditBalance, unit)}
            </div>
          </div>
        </div>

        {/* Tabs */}
        <div className="flex flex-wrap gap-2 border-b border-[var(--border-subtle)] pb-2">
          <button
            onClick={() => setTab("games")}
            className={`flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition ${
              tab === "games"
                ? "bg-red-600 text-white"
                : "bg-[var(--bg-card)] text-[var(--text-secondary)]"
            }`}
          >
            <Gamepad2 className="h-4 w-4" />
            تاریخچه بازی‌ها ({formatNumberFa(gameSessions.length)})
          </button>
          <button
            onClick={() => setTab("invoices")}
            className={`flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition ${
              tab === "invoices"
                ? "bg-red-600 text-white"
                : "bg-[var(--bg-card)] text-[var(--text-secondary)]"
            }`}
          >
            <Receipt className="h-4 w-4" />
            خریدهای فروشگاه ({formatNumberFa(invoices.length)})
          </button>
          <button
            onClick={() => setTab("finance")}
            className={`flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition ${
              tab === "finance"
                ? "bg-red-600 text-white"
                : "bg-[var(--bg-card)] text-[var(--text-secondary)]"
            }`}
          >
            <Wallet className="h-4 w-4" />
            تاریخچه مالی و پرداخت‌ها ({formatNumberFa(ledger.length)})
          </button>
        </div>

        {tab === "games" && (
          <div className="space-y-3">
            <div className="grid grid-cols-1 gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-3 sm:grid-cols-2 lg:grid-cols-5">
              <select
                value={gameFilter}
                onChange={(e) => setGameFilter(e.target.value)}
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-xs"
              >
                <option value="">همه بازی‌ها</option>
                <option value="ps5_eco">PS5 Eco</option>
                <option value="ps5_vip">PS5 VIP</option>
                <option value="pc">PC</option>
                <option value="rc">RC</option>
                <option value="dart">Dart</option>
                <option value="cr">CR</option>
                <option value="vr">VR</option>
              </select>
              <JalaliDatePicker
                value={startDate}
                onChange={setStartDate}
                placeholder="از تاریخ"
              />
              <JalaliDatePicker
                value={endDate}
                onChange={setEndDate}
                placeholder="تا تاریخ"
              />
              <input
                type="number"
                value={minAmount}
                onChange={(e) => setMinAmount(e.target.value)}
                placeholder="حداقل مبلغ"
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-xs"
              />
              <input
                value={staffFilter}
                onChange={(e) => setStaffFilter(e.target.value)}
                placeholder="نام پرسنل ثبت‌کننده..."
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-xs"
              />
            </div>

            <div className="overflow-x-auto rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)]">
              <table className="w-full text-right text-xs">
                <thead className="border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]">
                  <tr>
                    <th className="p-3">شماره</th>
                    <th className="p-3">بازی</th>
                    <th className="p-3">تاریخ</th>
                    <th className="p-3">ساعت</th>
                    <th className="p-3">مدت</th>
                    <th className="p-3">مبلغ نهایی</th>
                    <th className="p-3">پرداختی</th>
                    <th className="p-3">مانده</th>
                    <th className="p-3">ثبت‌کننده</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {filteredGames.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="p-6 text-center text-[var(--text-secondary)]">
                        سرویس بازی ثبت نشده است.
                      </td>
                    </tr>
                  ) : (
                    filteredGames.map((g) => (
                      <tr key={g.id} className="hover:bg-[var(--bg-elevated)]/40">
                        <td className="p-3 font-mono">{toPersianDigits(g.sessionNumber)}</td>
                        <td className="p-3 font-bold">{g.gameNameFa}</td>
                        <td className="p-3">{formatJalaliDate(g.sessionDate)}</td>
                        <td className="p-3">
                          {toPersianDigits(`${g.startTime} - ${g.endTime}`)}
                        </td>
                        <td className="p-3">{formatNumberFa(g.durationMinutes)} دقیقه</td>
                        <td className="p-3 font-bold">{formatToman(g.finalAmount, unit)}</td>
                        <td className="p-3 text-emerald-400">
                          {formatToman(g.paidAmount, unit)}
                        </td>
                        <td className="p-3 text-red-400">
                          {formatToman(g.remainingAmount, unit)}
                        </td>
                        <td className="p-3">{g.staffName}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === "invoices" && (
          <div className="space-y-3">
            {invoices.length === 0 ? (
              <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-8 text-center text-xs text-[var(--text-secondary)]">
                فاکتور فروشگاهی برای این مشتری ثبت نشده است.
              </div>
            ) : (
              invoices.map((inv) => (
                <div
                  key={inv.id}
                  className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-2.5">
                    <div className="flex items-center gap-2">
                      <Link
                        href={`/invoices/${inv.id}`}
                        className="font-mono text-sm font-bold text-red-400 hover:underline"
                      >
                        {toPersianDigits(inv.invoiceNumber)}
                      </Link>
                      <span className="text-xs text-[var(--text-secondary)]">
                        {formatJalaliDateTime(inv.invoiceDate)}
                      </span>
                      {inv.isStaffSale && (
                        <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] text-amber-400">
                          نرخ پرسنلی
                        </span>
                      )}
                      {inv.status === "cancelled" && (
                        <span className="rounded bg-red-600/20 px-1.5 py-0.5 text-[10px] text-red-400">
                          لغو شده
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-4 text-xs">
                      <span>جمع نهایی: {formatToman(inv.finalAmount, unit)}</span>
                      <span className="text-emerald-400">
                        پرداختی: {formatToman(inv.paidAmount, unit)}
                      </span>
                      <span className="text-red-400">
                        مانده: {formatToman(inv.remainingDebt, unit)}
                      </span>
                    </div>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-2 text-xs text-[var(--text-secondary)]">
                    {inv.items.map((it) => (
                      <span
                        key={it.id}
                        className="rounded-lg bg-[var(--bg-elevated)] px-2.5 py-1"
                      >
                        {it.productNameSnapshot} × {formatNumberFa(it.quantity)} (
                        {formatToman(it.lineTotal, unit)})
                      </span>
                    ))}
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {tab === "finance" && (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4">
              <h3 className="mb-3 text-sm font-bold">دفتر حساب مشتری (گردش جامع مالی)</h3>
              <div className="space-y-2 max-h-[500px] overflow-y-auto">
                {ledger.map((l) => (
                  <div
                    key={l.id}
                    className="flex items-center justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] p-2.5 text-xs"
                  >
                    <div>
                      <div className="font-medium text-[var(--text-primary)]">
                        {toPersianDigits(l.description)}
                      </div>
                      <div className="mt-0.5 text-[10px] text-[var(--text-secondary)]">
                        {formatJalaliDateTime(l.txDate)} | ثبت‌کننده: {l.staffName}
                      </div>
                    </div>
                    <div className="text-left">
                      <div
                        className={`font-bold ${
                          l.direction === "credit" ? "text-emerald-400" : "text-red-400"
                        }`}
                      >
                        {l.direction === "credit" ? "-" : "+"}
                        {formatToman(l.amount, unit)}
                      </div>
                      <div className="text-[10px] text-[var(--text-secondary)]">
                        مانده: {formatToman(l.balanceAfter, unit)}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4">
              <h3 className="mb-3 text-sm font-bold">تاریخچه پرداخت‌ها و استردادها</h3>
              <div className="space-y-2 max-h-[500px] overflow-y-auto">
                {payments.map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] p-2.5 text-xs"
                  >
                    <div>
                      <div className="font-bold">
                        {toPersianDigits(p.paymentNumber)} (
                        {PAYMENT_METHOD_LABELS[p.paymentMethod] ?? p.paymentMethod})
                      </div>
                      <div className="text-[10px] text-[var(--text-secondary)]">
                        {formatJalaliDateTime(p.paidAt)} | ثبت‌کننده: {p.staffName}
                      </div>
                      {p.notes && (
                        <div className="mt-0.5 text-[10px] text-[var(--text-secondary)]">
                          {toPersianDigits(p.notes)}
                        </div>
                      )}
                    </div>
                    <div
                      className={`font-bold ${
                        p.isRefund ? "text-amber-400" : "text-emerald-400"
                      }`}
                    >
                      {p.isRefund ? "استرداد " : ""}
                      {formatToman(p.amount, unit)}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Debt Settlement Modal */}
      {payOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-6">
            <h3 className="mb-4 text-base font-extrabold">
              ثبت پرداخت بدهی - {customer.firstName} {customer.lastName}
            </h3>
            <form onSubmit={handlePayDebt} className="space-y-3">
              <div className="rounded-xl bg-red-600/10 p-3 text-xs text-red-300">
                بدهی فعلی: <strong>{formatToman(balance.currentDebt, unit)}</strong>
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                  مبلغ پرداخت (تومان)
                </label>
                <input
                  type="number"
                  required
                  min={1}
                  max={balance.currentDebt}
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                  روش پرداخت
                </label>
                <select
                  value={payMethod}
                  onChange={(e) => setPayMethod(e.target.value)}
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-sm"
                >
                  <option value="cash">نقدی</option>
                  <option value="pos">کارتخوان</option>
                  <option value="card_to_card">کارت به کارت</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--text-secondary)]">توضیحات</label>
                <input
                  value={payNotes}
                  onChange={(e) => setPayNotes(e.target.value)}
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPayOpen(false)}
                  className="rounded-xl border border-[var(--border-subtle)] px-4 py-2 text-xs"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  disabled={paying}
                  className="rounded-xl bg-red-600 px-5 py-2 text-xs font-bold text-white"
                >
                  {paying ? "در حال ثبت..." : "ثبت پرداخت"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </AppShell>
  );
}
