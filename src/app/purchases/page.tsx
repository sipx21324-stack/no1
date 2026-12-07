"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Archive, CreditCard, Plus, Trash2, X } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { useAuth } from "@/components/AuthProvider";
import { DataTable, TableColumn } from "@/components/DataTable";
import { JalaliDatePicker } from "@/components/JalaliDatePicker";
import {
  formatJalaliDate,
  formatJalaliDateAscii,
  formatNumberFa,
  formatToman,
  toPersianDigits,
} from "@/lib/jalali";

interface PurchaseRow {
  id: number;
  purchaseNumber: string;
  supplierId: number;
  supplierName: string;
  supplierPhone: string;
  supplierInvoiceNo: string | null;
  purchaseDate: string;
  subtotal: number;
  discountAmount: number;
  shippingCost: number;
  finalAmount: number;
  paidAmount: number;
  remainingDebt: number;
  status: string;
  staffName: string;
  items: Array<{
    id: number;
    productName: string;
    quantity: number;
    unitCost: number;
    lineTotal: number;
  }>;
}

interface SupplierOption {
  id: number;
  name: string;
  phone: string;
}

interface ProductOption {
  id: number;
  nameFa: string;
  sku: string;
  purchasePrice: number;
}

export default function PurchasesPage() {
  const { can, settings, toast } = useAuth();
  const unit = settings.currency_unit || "تومان";

  const [purchases, setPurchases] = useState<PurchaseRow[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierOption[]>([]);
  const [products, setProducts] = useState<ProductOption[]>([]);
  const [loading, setLoading] = useState(true);

  // Create Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [supplierMode, setSupplierMode] = useState<"existing" | "new">("existing");
  const [supplierId, setSupplierId] = useState("");
  const [newSupplierName, setNewSupplierName] = useState("");
  const [newSupplierPhone, setNewSupplierPhone] = useState("");
  const [supplierInvoiceNo, setSupplierInvoiceNo] = useState("");
  const [purchaseDate, setPurchaseDate] = useState(formatJalaliDateAscii(new Date()));
  const [discountAmount, setDiscountAmount] = useState("0");
  const [shippingCost, setShippingCost] = useState("0");
  const [paidAmount, setPaidAmount] = useState("0");
  const [paymentMethod, setPaymentMethod] = useState("cash");
  const [notes, setNotes] = useState("");
  const [items, setItems] = useState<
    Array<{ productId: string; quantity: number; unitCost: number; expiryDate: string }>
  >([]);
  const [idempotencyKey, setIdempotencyKey] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // Pay Supplier Debt Modal
  const [payPurchase, setPayPurchase] = useState<PurchaseRow | null>(null);
  const [payDebtAmt, setPayDebtAmt] = useState("");
  const [payDebtMethod, setPayDebtMethod] = useState("cash");
  const [payDebtNotes, setPayDebtNotes] = useState("");
  const [payingDebt, setPayingDebt] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [purRes, supRes, prodRes] = await Promise.all([
        fetch("/api/purchases", { cache: "no-store" }),
        fetch("/api/suppliers", { cache: "no-store" }),
        fetch("/api/products", { cache: "no-store" }),
      ]);
      if (purRes.ok) setPurchases((await purRes.json()).purchases ?? []);
      if (supRes.ok) setSuppliers((await supRes.json()).suppliers ?? []);
      if (prodRes.ok) setProducts((await prodRes.json()).products ?? []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const openModal = () => {
    setSupplierMode(suppliers.length > 0 ? "existing" : "new");
    setSupplierId(suppliers[0]?.id ? String(suppliers[0].id) : "");
    setNewSupplierName("");
    setNewSupplierPhone("");
    setSupplierInvoiceNo("");
    setPurchaseDate(formatJalaliDateAscii(new Date()));
    setDiscountAmount("0");
    setShippingCost("0");
    setPaidAmount("0");
    setPaymentMethod("cash");
    setNotes("");
    const firstProd = products[0];
    setItems(
      firstProd
        ? [
            {
              productId: String(firstProd.id),
              quantity: 1,
              unitCost: firstProd.purchasePrice,
              expiryDate: "",
            },
          ]
        : []
    );
    setIdempotencyKey(`pur-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
    setModalOpen(true);
  };

  const subtotal = items.reduce((s, it) => s + it.quantity * it.unitCost, 0);
  const finalAmount = Math.max(
    0,
    subtotal - (Number(discountAmount) || 0) + (Number(shippingCost) || 0)
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (items.length === 0) {
      toast("حداقل یک کالا اضافه کنید", "error");
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch("/api/purchases", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          supplierId: supplierMode === "existing" ? Number(supplierId) : null,
          newSupplierName: supplierMode === "new" ? newSupplierName : null,
          newSupplierPhone: supplierMode === "new" ? newSupplierPhone : null,
          supplierInvoiceNo,
          purchaseDate,
          discountAmount: Number(discountAmount) || 0,
          shippingCost: Number(shippingCost) || 0,
          paidAmount: Number(paidAmount) || 0,
          paymentMethod,
          notes,
          idempotencyKey,
          items: items.map((it) => ({
            productId: Number(it.productId),
            quantity: it.quantity,
            unitCost: it.unitCost,
            expiryDate: it.expiryDate || null,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast(data.error || "خطا در ثبت خرید", "error");
      } else {
        toast(data.message, "success");
        setModalOpen(false);
        loadAll();
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeletePurchase = async (r: PurchaseRow) => {
    const reason = window.prompt(
      `حذف فاکتور خرید ${r.purchaseNumber} و انتقال به بایگانی حذف‌شده‌ها (موجودی انبار مرکزی و سند حسابداری اصلاح می‌شود).\nدلیل حذف:`,
      "حذف فاکتور خرید"
    );
    if (reason === null) return;
    const res = await fetch(`/api/purchases/${r.id}`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reason: reason.trim() || "حذف فاکتور خرید" }),
    });
    const data = await res.json();
    if (!res.ok) toast(data.error || "خطا در حذف فاکتور خرید", "error");
    else {
      toast(data.message, "success");
      loadAll();
    }
  };

  const handlePaySupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payPurchase) return;
    setPayingDebt(true);
    try {
      const res = await fetch(`/api/purchases/${payPurchase.id}/pay`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amount: Number(payDebtAmt),
          paymentMethod: payDebtMethod,
          notes: payDebtNotes,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast(data.error || "خطا در پرداخت به تأمین‌کننده", "error");
      } else {
        toast(data.message, "success");
        setPayPurchase(null);
        loadAll();
      }
    } finally {
      setPayingDebt(false);
    }
  };

  const columns: TableColumn<PurchaseRow>[] = [
    {
      key: "purchaseNumber",
      header: "شماره سند",
      exportValue: (r) => r.purchaseNumber,
      render: (r) => (
        <span className="font-mono text-xs font-bold text-red-400">
          {toPersianDigits(r.purchaseNumber)}
        </span>
      ),
    },
    {
      key: "supplier",
      header: "تأمین‌کننده",
      sortable: true,
      sortValue: (r) => r.supplierName,
      exportValue: (r) => r.supplierName,
      render: (r) => (
        <div className="text-xs">
          <div className="font-bold">{r.supplierName}</div>
          <div className="text-[10px] text-[var(--text-secondary)]">
            {toPersianDigits(r.supplierPhone)}
          </div>
        </div>
      ),
    },
    {
      key: "items",
      header: "اقلام خرید (ورود به انبار مرکزی)",
      exportValue: (r) =>
        r.items.map((i) => `${i.productName} (${i.quantity})`).join("، "),
      render: (r) => (
        <div className="text-[11px] space-y-0.5">
          {r.items.map((i) => (
            <div key={i.id}>
              {i.productName} × {formatNumberFa(i.quantity)} (فی{" "}
              {formatToman(i.unitCost, "")})
            </div>
          ))}
        </div>
      ),
    },
    {
      key: "date",
      header: "تاریخ خرید",
      sortable: true,
      sortValue: (r) => new Date(r.purchaseDate).getTime(),
      exportValue: (r) => formatJalaliDate(r.purchaseDate),
      render: (r) => <span className="text-xs">{formatJalaliDate(r.purchaseDate)}</span>,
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
      key: "debt",
      header: "پرداختی / بدهی",
      exportValue: (r) => r.remainingDebt,
      render: (r) => (
        <div className="text-xs">
          <div className="text-emerald-400">پرداختی: {formatToman(r.paidAmount, unit)}</div>
          {r.remainingDebt > 0 && (
            <div className="font-bold text-red-400">
              بدهی: {formatToman(r.remainingDebt, unit)}
            </div>
          )}
        </div>
      ),
    },
    {
      key: "actions",
      header: "تسویه و عملیات",
      render: (r) => (
        <div className="flex items-center gap-1.5">
          {r.remainingDebt > 0 && can("purchases", "edit") ? (
            <button
              onClick={() => {
                setPayPurchase(r);
                setPayDebtAmt(String(r.remainingDebt));
                setPayDebtNotes("");
              }}
              className="flex items-center gap-1 rounded-lg bg-red-600/15 px-2.5 py-1.5 text-xs font-bold text-red-400 hover:bg-red-600 hover:text-white"
            >
              <CreditCard className="h-3.5 w-3.5" />
              پرداخت بدهی
            </button>
          ) : (
            <span className="text-xs text-emerald-400">تسویه‌شده</span>
          )}
          {can("purchases", "delete") && (
            <button
              onClick={() => handleDeletePurchase(r)}
              className="rounded-lg border border-red-600/30 p-1.5 text-red-400 hover:bg-red-600 hover:text-white"
              title="حذف فاکتور خرید (انتقال به بایگانی)"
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
              <Archive className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-extrabold">خرید و تأمین کالا (ورود به انبار مرکزی)</h1>
              <p className="text-xs text-[var(--text-secondary)]">
                تمام خریدهای ثبت‌شده منحصراً وارد انبار مرکزی شده و هزینه هر محموله به‌صورت مستقل حفظ می‌شود
              </p>
            </div>
          </div>

          {can("purchases", "create") && (
            <button
              onClick={openModal}
              className="flex items-center gap-1.5 rounded-xl bg-red-600 px-4 py-2 text-xs font-bold text-white shadow hover:bg-red-700"
            >
              <Plus className="h-4 w-4" />
              ثبت فاکتور خرید جدید
            </button>
          )}
        </div>

        <DataTable
          data={purchases}
          columns={columns}
          searchPlaceholder="جستجوی شماره خرید یا نام تأمین‌کننده..."
          exportFilename="no1-purchases"
          exportTitle="گزارش خرید و تأمین کالا No1 Tech Club"
          emptyMessage={loading ? "در حال بارگذاری..." : "هنوز فاکتور خریدی ثبت نشده است."}
        />
      </div>

      {/* Create Purchase Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-3xl max-h-[92vh] overflow-y-auto rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-6">
            <div className="mb-4 flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
              <h2 className="text-base font-extrabold">ثبت خرید کالا از تأمین‌کننده</h2>
              <button onClick={() => setModalOpen(false)}>
                <X className="h-5 w-5 text-[var(--text-secondary)]" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setSupplierMode("existing")}
                  className={`rounded-xl px-3 py-1.5 text-xs font-bold ${
                    supplierMode === "existing"
                      ? "bg-red-600 text-white"
                      : "border border-[var(--border-subtle)]"
                  }`}
                >
                  انتخاب تأمین‌کننده قبلی
                </button>
                <button
                  type="button"
                  onClick={() => setSupplierMode("new")}
                  className={`rounded-xl px-3 py-1.5 text-xs font-bold ${
                    supplierMode === "new"
                      ? "bg-red-600 text-white"
                      : "border border-[var(--border-subtle)]"
                  }`}
                >
                  تعریف تأمین‌کننده جدید
                </button>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                {supplierMode === "existing" ? (
                  <div>
                    <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                      تأمین‌کننده *
                    </label>
                    <select
                      required
                      value={supplierId}
                      onChange={(e) => setSupplierId(e.target.value)}
                      className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-xs"
                    >
                      <option value="">-- انتخاب کنید --</option>
                      {suppliers.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name} ({toPersianDigits(s.phone)})
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <>
                    <div>
                      <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                        نام تأمین‌کننده جدید *
                      </label>
                      <input
                        required
                        value={newSupplierName}
                        onChange={(e) => setNewSupplierName(e.target.value)}
                        className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-xs"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                        شماره تماس *
                      </label>
                      <input
                        required
                        dir="ltr"
                        value={newSupplierPhone}
                        onChange={(e) => setNewSupplierPhone(e.target.value)}
                        className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-left text-xs"
                      />
                    </div>
                  </>
                )}

                <JalaliDatePicker
                  label="تاریخ خرید"
                  value={purchaseDate}
                  onChange={setPurchaseDate}
                />

                <div>
                  <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                    شماره فاکتور تأمین‌کننده
                  </label>
                  <input
                    value={supplierInvoiceNo}
                    onChange={(e) => setSupplierInvoiceNo(e.target.value)}
                    className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-xs"
                  />
                </div>
              </div>

              {/* Items */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold">اقلام فاکتور خرید</span>
                  <button
                    type="button"
                    onClick={() => {
                      const fp = products[0];
                      if (!fp) return;
                      setItems((p) => [
                        ...p,
                        {
                          productId: String(fp.id),
                          quantity: 1,
                          unitCost: fp.purchasePrice,
                          expiryDate: "",
                        },
                      ]);
                    }}
                    className="rounded-lg border border-red-600/40 bg-red-600/10 px-2.5 py-1 text-xs font-bold text-red-400"
                  >
                    + افزودن کالا
                  </button>
                </div>

                {items.map((it, idx) => (
                  <div
                    key={idx}
                    className="grid grid-cols-1 gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] p-2.5 sm:grid-cols-5 items-end"
                  >
                    <div className="sm:col-span-2">
                      <label className="mb-1 block text-[10px] text-[var(--text-secondary)]">
                        محصول
                      </label>
                      <select
                        value={it.productId}
                        onChange={(e) => {
                          const p = products.find((x) => x.id === Number(e.target.value));
                          setItems((prev) =>
                            prev.map((row, i) =>
                              i === idx
                                ? {
                                    ...row,
                                    productId: e.target.value,
                                    unitCost: p?.purchasePrice ?? row.unitCost,
                                  }
                                : row
                            )
                          );
                        }}
                        className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2 py-1.5 text-xs"
                      >
                        {products.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.nameFa} ({p.sku})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="mb-1 block text-[10px] text-[var(--text-secondary)]">
                        تعداد
                      </label>
                      <input
                        type="number"
                        min={1}
                        value={it.quantity}
                        onChange={(e) =>
                          setItems((prev) =>
                            prev.map((row, i) =>
                              i === idx
                                ? { ...row, quantity: Math.max(1, Number(e.target.value) || 1) }
                                : row
                            )
                          )
                        }
                        className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2 py-1.5 text-xs"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[10px] text-[var(--text-secondary)]">
                        قیمت واحد خرید
                      </label>
                      <input
                        type="number"
                        min={1}
                        value={it.unitCost}
                        onChange={(e) =>
                          setItems((prev) =>
                            prev.map((row, i) =>
                              i === idx
                                ? { ...row, unitCost: Number(e.target.value) || 0 }
                                : row
                            )
                          )
                        }
                        className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2 py-1.5 text-xs"
                      />
                    </div>
                    <div className="flex items-center gap-1">
                      <JalaliDatePicker
                        value={it.expiryDate}
                        onChange={(v) =>
                          setItems((prev) =>
                            prev.map((row, i) => (i === idx ? { ...row, expiryDate: v } : row))
                          )
                        }
                        placeholder="انقضا (اختیاری)"
                      />
                      {items.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setItems((p) => p.filter((_, i) => i !== idx))}
                          className="p-1.5 text-red-400"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              {/* Financials */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                    تخفیف (تومان)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={discountAmount}
                    onChange={(e) => setDiscountAmount(e.target.value)}
                    className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                    هزینه حمل (تومان)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={shippingCost}
                    onChange={(e) => setShippingCost(e.target.value)}
                    className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                    مبلغ پرداخت‌شده
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={finalAmount}
                    value={paidAmount}
                    onChange={(e) => setPaidAmount(e.target.value)}
                    className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                    روش پرداخت
                  </label>
                  <select
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value)}
                    className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-xs"
                  >
                    <option value="cash">نقدی</option>
                    <option value="pos">کارتخوان</option>
                    <option value="card_to_card">کارت به کارت</option>
                    <option value="bank">حساب بانکی</option>
                    <option value="credit">بدهی (نسیه)</option>
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--bg-primary)] p-3 text-xs">
                <span>مبلغ نهایی فاکتور: <strong>{formatToman(finalAmount, unit)}</strong></span>
                <span className="text-red-400">
                  بدهی به تأمین‌کننده:{" "}
                  <strong>{formatToman(Math.max(0, finalAmount - (Number(paidAmount) || 0)), unit)}</strong>
                </span>
              </div>

              <div className="flex justify-end gap-2">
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
                  {submitting ? "در حال ثبت..." : "تأیید خرید و ورود به انبار مرکزی"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Pay Supplier Modal */}
      {payPurchase && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-6">
            <h3 className="mb-3 text-base font-extrabold">
              پرداخت بدهی خرید {toPersianDigits(payPurchase.purchaseNumber)}
            </h3>
            <form onSubmit={handlePaySupplier} className="space-y-3">
              <div className="rounded-xl bg-red-600/10 p-3 text-xs text-red-300">
                بدهی باقی‌مانده به «{payPurchase.supplierName}»:{" "}
                <strong>{formatToman(payPurchase.remainingDebt, unit)}</strong>
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                  مبلغ پرداختی (تومان)
                </label>
                <input
                  type="number"
                  required
                  min={1}
                  max={payPurchase.remainingDebt}
                  value={payDebtAmt}
                  onChange={(e) => setPayDebtAmt(e.target.value)}
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                  روش پرداخت
                </label>
                <select
                  value={payDebtMethod}
                  onChange={(e) => setPayDebtMethod(e.target.value)}
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-sm"
                >
                  <option value="cash">نقدی</option>
                  <option value="pos">کارتخوان</option>
                  <option value="card_to_card">کارت به کارت</option>
                  <option value="bank">انتقال بانکی</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--text-secondary)]">توضیحات</label>
                <input
                  value={payDebtNotes}
                  onChange={(e) => setPayDebtNotes(e.target.value)}
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-xs"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPayPurchase(null)}
                  className="rounded-xl border border-[var(--border-subtle)] px-4 py-2 text-xs"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  disabled={payingDebt}
                  className="rounded-xl bg-red-600 px-5 py-2 text-xs font-bold text-white"
                >
                  {payingDebt ? "در حال ثبت..." : "ثبت پرداخت"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </AppShell>
  );
}
