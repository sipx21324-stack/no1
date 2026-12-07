"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Minus,
  Plus,
  Search,
  ShoppingCart,
  Trash2,
  UserCheck,
  UserPlus,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { useAuth } from "@/components/AuthProvider";
import { formatNumberFa, formatToman, toPersianDigits } from "@/lib/jalali";

interface ProductPosItem {
  id: number;
  sku: string;
  nameFa: string;
  categoryName: string;
  unit: string;
  regularSellPrice: number;
  staffSellPrice: number;
  clubQty: number;
  centralQty: number;
  isActive: boolean;
}

interface CustomerOption {
  id: number;
  customerCode: string;
  firstName: string;
  lastName: string;
  phone: string;
  isStaff: boolean;
}

interface CartRow {
  product: ProductPosItem;
  quantity: number;
}

export default function PosPage() {
  const { user, settings, toast } = useAuth();
  const unit = settings.currency_unit || "تومان";
  const router = useRouter();

  const [products, setProducts] = useState<ProductPosItem[]>([]);
  const [customers, setCustomers] = useState<CustomerOption[]>([]);
  const [searchQ, setSearchQ] = useState("");
  const [catFilter, setCatFilter] = useState("");

  // Customer selection
  const [custMode, setCustMode] = useState<"existing" | "new">("existing");
  const [custSearch, setCustSearch] = useState("");
  const [customerId, setCustomerId] = useState("");
  const [newFirstName, setNewFirstName] = useState("");
  const [newLastName, setNewLastName] = useState("");
  const [newPhone, setNewPhone] = useState("");
  const [isStaffSale, setIsStaffSale] = useState(false);

  // Cart & Discount
  const [cart, setCart] = useState<CartRow[]>([]);
  const [discountAmount, setDiscountAmount] = useState("0");
  const [notes, setNotes] = useState("");

  // Split Payments
  const [cashAmt, setCashAmt] = useState(0);
  const [posAmt, setPosAmt] = useState(0);
  const [cardAmt, setCardAmt] = useState(0);
  const [debtAmt, setDebtAmt] = useState(0);

  const [idempotencyKey, setIdempotencyKey] = useState(
    `inv-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  );
  const [submitting, setSubmitting] = useState(false);

  const loadData = useCallback(async () => {
    const [pRes, cRes] = await Promise.all([
      fetch("/api/products", { cache: "no-store" }),
      fetch("/api/customers", { cache: "no-store" }),
    ]);
    if (pRes.ok) {
      const pd = await pRes.json();
      setProducts((pd.products ?? []).filter((p: ProductPosItem) => p.isActive));
    }
    if (cRes.ok) {
      const cd = await cRes.json();
      setCustomers(cd.customers ?? []);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const selectedCustomer = customers.find((c) => String(c.id) === customerId);
  useEffect(() => {
    if (selectedCustomer?.isStaff) {
      setIsStaffSale(true);
    }
  }, [selectedCustomer]);

  const subtotal = useMemo(() => {
    return cart.reduce((sum, item) => {
      const price = isStaffSale
        ? item.product.staffSellPrice
        : item.product.regularSellPrice;
      return sum + price * item.quantity;
    }, 0);
  }, [cart, isStaffSale]);

  const finalAmount = Math.max(0, subtotal - (Number(discountAmount) || 0));

  // Auto-sync default single cash payment if user hasn't split yet
  useEffect(() => {
    const totalEntered = cashAmt + posAmt + cardAmt + debtAmt;
    if (totalEntered === 0 || (posAmt === 0 && cardAmt === 0 && debtAmt === 0)) {
      setCashAmt(finalAmount);
    }
  }, [finalAmount]);

  const addToCart = (prod: ProductPosItem) => {
    if (prod.clubQty <= 0) {
      toast(`موجودی گیم‌کلاب برای «${prod.nameFa}» صفر است. ابتدا از انبار مرکزی انتقال دهید.`, "error");
      return;
    }
    setCart((prev) => {
      const existing = prev.find((r) => r.product.id === prod.id);
      if (existing) {
        if (existing.quantity + 1 > prod.clubQty) {
          toast(
            `بیش از موجودی گیم‌کلاب (${formatNumberFa(prod.clubQty)}) امکان فروش وجود ندارد`,
            "error"
          );
          return prev;
        }
        return prev.map((r) =>
          r.product.id === prod.id ? { ...r, quantity: r.quantity + 1 } : r
        );
      }
      return [...prev, { product: prod, quantity: 1 }];
    });
  };

  const updateCartQty = (prodId: number, delta: number) => {
    setCart((prev) =>
      prev
        .map((r) => {
          if (r.product.id !== prodId) return r;
          const nextQty = r.quantity + delta;
          if (nextQty <= 0) return null;
          if (nextQty > r.product.clubQty) {
            toast("تعداد درخواستی بیشتر از موجودی گیم‌کلاب است", "error");
            return r;
          }
          return { ...r, quantity: nextQty };
        })
        .filter(Boolean) as CartRow[]
    );
  };

  const applyQuickMethod = (method: "cash" | "pos" | "card" | "credit") => {
    setCashAmt(method === "cash" ? finalAmount : 0);
    setPosAmt(method === "pos" ? finalAmount : 0);
    setCardAmt(method === "card" ? finalAmount : 0);
    setDebtAmt(method === "credit" ? finalAmount : 0);
  };

  const paymentSum = cashAmt + posAmt + cardAmt + debtAmt;

  const handleCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (cart.length === 0) {
      toast("سبد خرید خالی است", "error");
      return;
    }
    if (custMode === "existing" && !customerId) {
      toast("لطفاً مشتری را انتخاب کنید یا مشتری جدید ثبت کنید", "error");
      return;
    }
    if (paymentSum !== finalAmount) {
      toast(
        `جمع مبالغ پرداختی و بدهی (${formatToman(paymentSum, unit)}) باید دقیقاً برابر مبلغ نهایی (${formatToman(finalAmount, unit)}) باشد`,
        "error"
      );
      return;
    }

    setSubmitting(true);
    try {
      const paymentsPayload = [
        { method: "cash", amount: cashAmt },
        { method: "pos", amount: posAmt },
        { method: "card_to_card", amount: cardAmt },
        { method: "credit", amount: debtAmt },
      ].filter((p) => p.amount > 0);

      const res = await fetch("/api/invoices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customerId: custMode === "existing" ? Number(customerId) : null,
          newCustomerFirstName: custMode === "new" ? newFirstName : null,
          newCustomerLastName: custMode === "new" ? newLastName : null,
          newCustomerPhone: custMode === "new" ? newPhone : null,
          isStaffSale,
          discountAmount: Number(discountAmount) || 0,
          notes,
          idempotencyKey,
          items: cart.map((c) => ({
            productId: c.product.id,
            quantity: c.quantity,
          })),
          payments: paymentsPayload,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast(data.error || "خطا در ثبت فاکتور", "error");
      } else {
        toast(data.message, "success");
        setCart([]);
        setDiscountAmount("0");
        setCashAmt(0);
        setPosAmt(0);
        setCardAmt(0);
        setDebtAmt(0);
        setIdempotencyKey(`inv-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
        router.push(`/invoices/${data.invoice.id}`);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const categories = Array.from(new Set(products.map((p) => p.categoryName)));
  const filteredProducts = products.filter((p) => {
    if (catFilter && p.categoryName !== catFilter) return false;
    if (searchQ.trim()) {
      const q = searchQ.trim().toLowerCase();
      return `${p.nameFa} ${p.sku}`.toLowerCase().includes(q);
    }
    return true;
  });

  const filteredCustomers = customers.filter((c) => {
    if (!custSearch.trim()) return true;
    const q = custSearch.trim().toLowerCase();
    return `${c.firstName} ${c.lastName} ${c.phone} ${c.customerCode}`
      .toLowerCase()
      .includes(q);
  });

  const canDiscount =
    user &&
    ["super_admin", "manager", "sales_fridge_manager"].includes(user.roleSlug);

  return (
    <AppShell>
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left 7 cols: Product Picker */}
        <div className="lg:col-span-7 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4">
            <div className="flex items-center gap-2">
              <ShoppingCart className="h-5 w-5 text-red-500" />
              <h1 className="text-base font-extrabold">فروش سریع فروشگاه و یخچال (POS)</h1>
            </div>
            <span className="text-[11px] text-amber-400">
              کسر موجودی فقط از انبار گیم‌کلاب
            </span>
          </div>

          <div className="flex flex-wrap gap-2">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-secondary)]" />
              <input
                value={searchQ}
                onChange={(e) => setSearchQ(e.target.value)}
                placeholder="جستجوی نام محصول یا کد..."
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] py-2 pr-9 pl-3 text-xs outline-none focus:border-red-500"
              />
            </div>
            <button
              onClick={() => setCatFilter("")}
              className={`rounded-xl px-3 py-2 text-xs font-bold ${
                !catFilter
                  ? "bg-red-600 text-white"
                  : "border border-[var(--border-subtle)] bg-[var(--bg-card)] text-[var(--text-secondary)]"
              }`}
            >
              همه
            </button>
            {categories.map((c) => (
              <button
                key={c}
                onClick={() => setCatFilter(c)}
                className={`rounded-xl px-3 py-2 text-xs font-bold ${
                  catFilter === c
                    ? "bg-red-600 text-white"
                    : "border border-[var(--border-subtle)] bg-[var(--bg-card)] text-[var(--text-secondary)]"
                }`}
              >
                {c}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {filteredProducts.map((p) => {
              const price = isStaffSale ? p.staffSellPrice : p.regularSellPrice;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => addToCart(p)}
                  disabled={p.clubQty <= 0}
                  className={`flex flex-col justify-between rounded-2xl border p-3.5 text-right transition ${
                    p.clubQty <= 0
                      ? "border-[var(--border-subtle)] bg-[var(--bg-card)] opacity-45 cursor-not-allowed"
                      : "border-[var(--border-subtle)] bg-[var(--bg-card)] hover:border-red-500/70 hover:bg-[var(--bg-elevated)]"
                  }`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-sm font-bold">{p.nameFa}</span>
                      <span
                        className={`rounded-lg px-2 py-0.5 text-[10px] font-bold ${
                          p.clubQty > 0
                            ? "bg-emerald-600/15 text-emerald-400"
                            : "bg-red-600/15 text-red-400"
                        }`}
                      >
                        کلاب: {formatNumberFa(p.clubQty)} {p.unit}
                      </span>
                    </div>
                    <div className="mt-1 text-[10px] text-[var(--text-secondary)]">
                      {p.categoryName} | انبار مرکزی: {formatNumberFa(p.centralQty)}
                    </div>
                  </div>
                  <div className="mt-3 flex items-center justify-between border-t border-[var(--border-subtle)] pt-2">
                    <span className="text-xs font-extrabold text-red-400">
                      {formatToman(price, unit)}
                    </span>
                    <span className="rounded-lg bg-red-600/15 px-2 py-0.5 text-[10px] font-bold text-red-400">
                      + افزودن
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Right 5 cols: Customer, Cart & Split Checkout */}
        <form
          onSubmit={handleCheckout}
          className="lg:col-span-5 space-y-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 h-fit sticky top-20"
        >
          {/* Customer Picker */}
          <div className="space-y-2 border-b border-[var(--border-subtle)] pb-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold">۱. انتخاب یا ثبت خریدار</span>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => setCustMode("existing")}
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-bold ${
                    custMode === "existing"
                      ? "bg-red-600 text-white"
                      : "border border-[var(--border-subtle)]"
                  }`}
                >
                  مشتری قبلی
                </button>
                <button
                  type="button"
                  onClick={() => setCustMode("new")}
                  className={`flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold ${
                    custMode === "new"
                      ? "bg-red-600 text-white"
                      : "border border-[var(--border-subtle)]"
                  }`}
                >
                  <UserPlus className="h-3 w-3" />
                  مشتری جدید
                </button>
              </div>
            </div>

            {custMode === "existing" ? (
              <div className="space-y-1.5">
                <input
                  value={custSearch}
                  onChange={(e) => setCustSearch(e.target.value)}
                  placeholder="جستجوی نام یا موبایل مشتری..."
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-1.5 text-xs"
                />
                <select
                  required
                  value={customerId}
                  onChange={(e) => setCustomerId(e.target.value)}
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-xs"
                >
                  <option value="">-- انتخاب مشتری --</option>
                  {filteredCustomers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.firstName} {c.lastName} ({toPersianDigits(c.phone)})
                      {c.isStaff ? " [پرسنل]" : ""}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div className="grid grid-cols-3 gap-2">
                <input
                  required
                  value={newFirstName}
                  onChange={(e) => setNewFirstName(e.target.value)}
                  placeholder="نام *"
                  className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-2.5 py-2 text-xs"
                />
                <input
                  required
                  value={newLastName}
                  onChange={(e) => setNewLastName(e.target.value)}
                  placeholder="نام خانوادگی *"
                  className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-2.5 py-2 text-xs"
                />
                <input
                  required
                  dir="ltr"
                  value={newPhone}
                  onChange={(e) => setNewPhone(e.target.value)}
                  placeholder="0912..."
                  className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-2.5 py-2 text-left text-xs"
                />
              </div>
            )}

            <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-2 text-xs font-bold text-amber-300">
              <input
                type="checkbox"
                checked={isStaffSale}
                onChange={(e) => setIsStaffSale(e.target.checked)}
                className="accent-red-600"
              />
              <UserCheck className="h-4 w-4" />
              <span>پرسنل (اعمال خودکار قیمت فروش پرسنلی)</span>
            </label>
          </div>

          {/* Cart */}
          <div className="space-y-2 border-b border-[var(--border-subtle)] pb-3">
            <span className="text-xs font-bold">۲. سبد خرید ({formatNumberFa(cart.length)} قلم)</span>
            {cart.length === 0 ? (
              <div className="rounded-xl bg-[var(--bg-primary)] py-6 text-center text-xs text-[var(--text-secondary)]">
                محصولی به سبد خرید اضافه نشده است.
              </div>
            ) : (
              <div className="space-y-2 max-h-56 overflow-y-auto">
                {cart.map((row) => {
                  const unitPrice = isStaffSale
                    ? row.product.staffSellPrice
                    : row.product.regularSellPrice;
                  return (
                    <div
                      key={row.product.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] p-2 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="font-bold truncate">{row.product.nameFa}</div>
                        <div className="text-[10px] text-[var(--text-secondary)]">
                          فی: {formatToman(unitPrice, unit)}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => updateCartQty(row.product.id, -1)}
                          className="rounded-lg border border-[var(--border-subtle)] p-1 hover:border-red-500"
                        >
                          <Minus className="h-3 w-3" />
                        </button>
                        <span className="w-6 text-center font-bold">
                          {formatNumberFa(row.quantity)}
                        </span>
                        <button
                          type="button"
                          onClick={() => updateCartQty(row.product.id, 1)}
                          className="rounded-lg border border-[var(--border-subtle)] p-1 hover:border-red-500"
                        >
                          <Plus className="h-3 w-3" />
                        </button>
                      </div>

                      <div className="text-left font-bold min-w-[85px]">
                        {formatToman(unitPrice * row.quantity, "")}
                      </div>

                      <button
                        type="button"
                        onClick={() =>
                          setCart((p) => p.filter((x) => x.product.id !== row.product.id))
                        }
                        className="text-red-400 hover:text-red-300"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Totals & Discount */}
          <div className="space-y-2 text-xs">
            <div className="flex justify-between">
              <span className="text-[var(--text-secondary)]">جمع کل:</span>
              <span className="font-bold">{formatToman(subtotal, unit)}</span>
            </div>
            {canDiscount && (
              <div className="flex items-center justify-between gap-3">
                <span className="text-[var(--text-secondary)]">تخفیف (تومان):</span>
                <input
                  type="number"
                  min={0}
                  max={subtotal}
                  value={discountAmount}
                  onChange={(e) => setDiscountAmount(e.target.value)}
                  className="w-32 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-2 py-1 text-left font-bold"
                />
              </div>
            )}
            <div className="flex justify-between rounded-xl bg-red-600/15 p-2.5 text-sm font-extrabold text-red-400">
              <span>مبلغ نهایی قابل پرداخت:</span>
              <span>{formatToman(finalAmount, unit)}</span>
            </div>
          </div>

          {/* Mixed / Split Payment Section */}
          <div className="space-y-2.5 border-t border-[var(--border-subtle)] pt-3">
            <div className="flex flex-wrap items-center justify-between gap-1">
              <span className="text-xs font-bold">۳. روش پرداخت (تکی یا ترکیبی)</span>
              <div className="flex gap-1 text-[10px]">
                <button
                  type="button"
                  onClick={() => applyQuickMethod("cash")}
                  className="rounded bg-[var(--bg-elevated)] px-2 py-1 hover:bg-red-600 hover:text-white"
                >
                  تمام نقدی
                </button>
                <button
                  type="button"
                  onClick={() => applyQuickMethod("pos")}
                  className="rounded bg-[var(--bg-elevated)] px-2 py-1 hover:bg-red-600 hover:text-white"
                >
                  تمام کارتخوان
                </button>
                <button
                  type="button"
                  onClick={() => applyQuickMethod("card")}
                  className="rounded bg-[var(--bg-elevated)] px-2 py-1 hover:bg-red-600 hover:text-white"
                >
                  کارت به کارت
                </button>
                <button
                  type="button"
                  onClick={() => applyQuickMethod("credit")}
                  className="rounded bg-[var(--bg-elevated)] px-2 py-1 hover:bg-red-600 hover:text-white"
                >
                  کل بدهی
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs">
              <div>
                <label className="mb-0.5 block text-[10px] text-[var(--text-secondary)]">
                  نقدی
                </label>
                <input
                  type="number"
                  min={0}
                  value={cashAmt}
                  onChange={(e) => setCashAmt(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-2.5 py-1.5"
                />
              </div>
              <div>
                <label className="mb-0.5 block text-[10px] text-[var(--text-secondary)]">
                  کارتخوان
                </label>
                <input
                  type="number"
                  min={0}
                  value={posAmt}
                  onChange={(e) => setPosAmt(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-2.5 py-1.5"
                />
              </div>
              <div>
                <label className="mb-0.5 block text-[10px] text-[var(--text-secondary)]">
                  کارت به کارت
                </label>
                <input
                  type="number"
                  min={0}
                  value={cardAmt}
                  onChange={(e) => setCardAmt(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-2.5 py-1.5"
                />
              </div>
              <div>
                <label className="mb-0.5 block text-[10px] text-red-400">
                  بدهی (نسیه مشتری)
                </label>
                <input
                  type="number"
                  min={0}
                  value={debtAmt}
                  onChange={(e) => setDebtAmt(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full rounded-lg border border-red-500/40 bg-[var(--bg-primary)] px-2.5 py-1.5"
                />
              </div>
            </div>

            {paymentSum !== finalAmount && finalAmount > 0 && (
              <div className="rounded-lg bg-amber-500/10 p-2 text-[11px] text-amber-300">
                اختلاف جمع پرداختی‌ها با مبلغ فاکتور:{" "}
                <strong>{formatToman(finalAmount - paymentSum, unit)}</strong>
              </div>
            )}

            <input
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="توضیحات فاکتور (اختیاری)..."
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-xs"
            />
          </div>

          <button
            type="submit"
            disabled={submitting || cart.length === 0}
            className="w-full rounded-xl bg-red-600 py-3 text-sm font-bold text-white shadow-[0_6px_20px_rgba(220,38,38,0.4)] hover:bg-red-700 disabled:opacity-50"
          >
            {submitting ? "در حال صدور فاکتور..." : "ثبت و صدور فاکتور نهایی"}
          </button>
        </form>
      </div>
    </AppShell>
  );
}
