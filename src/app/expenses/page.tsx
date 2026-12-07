"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Plus, Trash2, Wallet, X } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { useAuth } from "@/components/AuthProvider";
import { DataTable, TableColumn } from "@/components/DataTable";
import { JalaliDatePicker } from "@/components/JalaliDatePicker";
import { PAYMENT_METHOD_LABELS } from "@/lib/accounting";
import {
  formatJalaliDate,
  formatJalaliDateAscii,
  formatToman,
  toPersianDigits,
} from "@/lib/jalali";

const EXPENSE_CATEGORIES: Record<string, string> = {
  product_purchase: "خرید محصولات (غیرانباری)",
  staff_salary: "حقوق پرسنل",
  rent: "اجاره",
  utilities: "برق و آب و گاز",
  internet: "اینترنت",
  repairs: "تعمیرات",
  marketing: "تبلیغات",
  operational: "هزینه‌های جاری",
  other: "سایر هزینه‌ها",
};

interface ExpenseRow {
  id: number;
  expenseNumber: string;
  title: string;
  category: string;
  amount: number;
  expenseDate: string;
  paymentMethod: string;
  cashAccountName: string;
  payerName: string;
  receiptImageUrl: string | null;
  description: string | null;
  status: string;
  staffName: string;
}

export default function ExpensesPage() {
  const { user, can, settings, toast } = useAuth();
  const unit = settings.currency_unit || "تومان";

  const [expenses, setExpenses] = useState<ExpenseRow[]>([]);
  const [catFilter, setCatFilter] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");

  const [modalOpen, setModalOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("operational");
  const [amount, setAmount] = useState("");
  const [expenseDate, setExpenseDate] = useState(formatJalaliDateAscii(new Date()));
  const [paymentMethod, setPaymentMethod] = useState("cash");
  const [payerName, setPayerName] = useState("");
  const [description, setDescription] = useState("");
  const [receiptImageUrl, setReceiptImageUrl] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const loadExpenses = useCallback(async () => {
    const p = new URLSearchParams();
    if (catFilter) p.set("category", catFilter);
    if (startDate) p.set("startDate", startDate);
    if (endDate) p.set("endDate", endDate);
    const res = await fetch(`/api/expenses?${p.toString()}`, { cache: "no-store" });
    if (res.ok) setExpenses((await res.json()).expenses ?? []);
  }, [catFilter, startDate, endDate]);

  useEffect(() => {
    loadExpenses();
  }, [loadExpenses]);

  const handleFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    if (f.size > 1024 * 1024) {
      toast("حجم تصویر رسید نباید بیشتر از ۱ مگابایت باشد", "error");
      return;
    }
    const r = new FileReader();
    r.onload = () => {
      if (typeof r.result === "string") setReceiptImageUrl(r.result);
    };
    r.readAsDataURL(f);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await fetch("/api/expenses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          category,
          amount: Number(amount),
          expenseDate,
          paymentMethod,
          payerName: payerName || user?.fullName || user?.username,
          description,
          receiptImageUrl: receiptImageUrl || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast(data.error || "خطا در ثبت هزینه", "error");
      } else {
        toast(data.message, "success");
        setModalOpen(false);
        setTitle("");
        setAmount("");
        setDescription("");
        setReceiptImageUrl("");
        loadExpenses();
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleReverse = async (row: ExpenseRow) => {
    const reason = window.prompt(`دلیل برگشت سند هزینه ${row.expenseNumber}:`);
    if (!reason || !reason.trim()) return;
    const res = await fetch("/api/expenses", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ expenseId: row.id, reason: reason.trim() }),
    });
    const data = await res.json();
    if (res.ok) {
      toast(data.message, "success");
      loadExpenses();
    } else {
      toast(data.error || "خطا", "error");
    }
  };

  const columns: TableColumn<ExpenseRow>[] = [
    {
      key: "expenseNumber",
      header: "شماره سند",
      exportValue: (r) => r.expenseNumber,
      render: (r) => (
        <span className="font-mono text-xs text-red-400">
          {toPersianDigits(r.expenseNumber)}
        </span>
      ),
    },
    {
      key: "title",
      header: "عنوان هزینه",
      sortable: true,
      sortValue: (r) => r.title,
      exportValue: (r) => r.title,
      render: (r) => (
        <div className="text-xs">
          <div className="font-bold">{r.title}</div>
          <div className="text-[10px] text-[var(--text-secondary)]">
            {EXPENSE_CATEGORIES[r.category] ?? r.category}
          </div>
        </div>
      ),
    },
    {
      key: "amount",
      header: "مبلغ",
      sortable: true,
      sortValue: (r) => r.amount,
      exportValue: (r) => r.amount,
      render: (r) => (
        <span className="text-xs font-extrabold text-red-400">
          {formatToman(r.amount, unit)}
        </span>
      ),
    },
    {
      key: "date",
      header: "تاریخ",
      sortable: true,
      sortValue: (r) => new Date(r.expenseDate).getTime(),
      exportValue: (r) => formatJalaliDate(r.expenseDate),
      render: (r) => <span className="text-xs">{formatJalaliDate(r.expenseDate)}</span>,
    },
    {
      key: "method",
      header: "حساب / روش",
      exportValue: (r) => `${r.cashAccountName} (${PAYMENT_METHOD_LABELS[r.paymentMethod] ?? r.paymentMethod})`,
      render: (r) => (
        <div className="text-xs">
          <div>{r.cashAccountName}</div>
          <div className="text-[10px] text-[var(--text-secondary)]">
            پرداخت‌کننده: {r.payerName}
          </div>
        </div>
      ),
    },
    {
      key: "status",
      header: "وضعیت",
      exportValue: (r) => r.status,
      render: (r) =>
        r.status === "reversed" ? (
          <span className="rounded bg-zinc-700/40 px-2 py-0.5 text-xs text-zinc-400">
            برگشت‌خورده
          </span>
        ) : (
          <span className="rounded bg-emerald-600/15 px-2 py-0.5 text-xs text-emerald-400">
            ثبت قطعی
          </span>
        ),
    },
    {
      key: "actions",
      header: "عملیات",
      render: (r) => (
        <div className="flex items-center gap-2">
          {r.receiptImageUrl && (
            <a
              href={r.receiptImageUrl}
              target="_blank"
              rel="noreferrer"
              className="text-[11px] text-red-400 underline"
            >
              رسید
            </a>
          )}
          {r.status === "active" && can("expenses", "delete") && (
            <button
              onClick={() => handleReverse(r)}
              className="rounded-lg border border-red-600/30 p-1 text-red-400 hover:bg-red-600 hover:text-white"
              title="حذف هزینه و انتقال به بایگانی (با سند اصلاحی)"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      ),
    },
  ];

  const activeTotal = expenses
    .filter((e) => e.status === "active")
    .reduce((s, e) => s + e.amount, 0);

  return (
    <AppShell>
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-red-600/15 text-red-500">
              <Wallet className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-extrabold">ثبت و مدیریت هزینه‌ها</h1>
              <p className="text-xs text-[var(--text-secondary)]">
                حقوق، اجاره، قبوض، اینترنت، تعمیرات، تبلیغات و هزینه‌های جاری متصل به صندوق و حسابداری
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="rounded-xl border border-red-600/30 bg-red-600/10 px-3.5 py-2 text-xs">
              جمع هزینه‌های فعال: <strong className="text-red-400">{formatToman(activeTotal, unit)}</strong>
            </div>
            {can("expenses", "create") && (
              <button
                onClick={() => {
                  setPayerName(user?.fullName || user?.username || "");
                  setModalOpen(true);
                }}
                className="flex items-center gap-1.5 rounded-xl bg-red-600 px-4 py-2 text-xs font-bold text-white shadow hover:bg-red-700"
              >
                <Plus className="h-4 w-4" />
                ثبت هزینه جدید
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-3 sm:grid-cols-3">
          <select
            value={catFilter}
            onChange={(e) => setCatFilter(e.target.value)}
            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-xs"
          >
            <option value="">همه دسته‌بندی‌ها</option>
            {Object.entries(EXPENSE_CATEGORIES).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
          <JalaliDatePicker value={startDate} onChange={setStartDate} placeholder="از تاریخ" />
          <JalaliDatePicker value={endDate} onChange={setEndDate} placeholder="تا تاریخ" />
        </div>

        <DataTable
          data={expenses}
          columns={columns}
          searchPlaceholder="جستجوی عنوان هزینه یا پرداخت‌کننده..."
          exportFilename="no1-expenses"
          exportTitle="گزارش هزینه‌های No1 Tech Club"
        />
      </div>

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-lg rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-6">
            <div className="mb-4 flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
              <h2 className="text-base font-extrabold">ثبت هزینه جدید</h2>
              <button onClick={() => setModalOpen(false)}>
                <X className="h-5 w-5 text-[var(--text-secondary)]" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-secondary)]">عنوان هزینه *</label>
                  <input
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-secondary)]">دسته‌بندی *</label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-xs"
                  >
                    {Object.entries(EXPENSE_CATEGORIES).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-secondary)]">مبلغ (تومان) *</label>
                  <input
                    type="number"
                    required
                    min={1}
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-sm font-bold"
                  />
                </div>
                <JalaliDatePicker
                  label="تاریخ هزینه"
                  value={expenseDate}
                  onChange={setExpenseDate}
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-secondary)]">روش پرداخت</label>
                  <select
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value)}
                    className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-xs"
                  >
                    <option value="cash">صندوق نقدی</option>
                    <option value="pos">کارتخوان</option>
                    <option value="card_to_card">کارت به کارت</option>
                    <option value="bank">حساب بانکی</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-secondary)]">پرداخت‌کننده *</label>
                  <input
                    required
                    value={payerName}
                    onChange={(e) => setPayerName(e.target.value)}
                    className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                  تصویر فاکتور یا رسید (اختیاری)
                </label>
                <input type="file" accept="image/*" onChange={handleFile} className="text-xs" />
              </div>

              <div>
                <label className="mb-1 block text-xs text-[var(--text-secondary)]">توضیحات</label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-xs"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-xl border border-[var(--border-subtle)] px-4 py-2 text-xs"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-xl bg-red-600 px-5 py-2 text-xs font-bold text-white"
                >
                  {submitting ? "در حال ثبت..." : "ثبت هزینه"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </AppShell>
  );
}
