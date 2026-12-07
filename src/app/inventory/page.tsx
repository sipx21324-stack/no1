"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowLeftRight, Warehouse } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { useAuth } from "@/components/AuthProvider";
import { DataTable, TableColumn } from "@/components/DataTable";
import { JalaliDatePicker } from "@/components/JalaliDatePicker";
import {
  formatJalaliDateTime,
  formatNumberFa,
  formatToman,
  toPersianDigits,
} from "@/lib/jalali";

const MOV_LABELS: Record<string, string> = {
  purchase_in: "خرید و ورود به انبار مرکزی",
  transfer_to_club: "انتقال به گیم‌کلاب",
  transfer_to_central: "بازگشت به انبار مرکزی",
  sale_out: "فروش فروشگاه",
  sale_return: "برگشت از فروش / لغو فاکتور",
  waste: "ضایعات / کسری",
  adjustment_in: "تعدیل افزایشی",
  adjustment_out: "تعدیل کاهشی",
};

interface ProductSummary {
  id: number;
  sku: string;
  nameFa: string;
  unit: string;
  centralQty: number;
  clubQty: number;
  totalQty: number;
  centralValue: number;
  clubValue: number;
}

interface MovementRow {
  id: number;
  movementNumber: string;
  productId: number;
  productName: string;
  productSku: string;
  productUnit: string;
  warehouseCode: string;
  warehouseName: string;
  movementType: string;
  quantity: number;
  balanceAfter: number;
  unitCost: number;
  notes: string | null;
  movementDate: string;
  staffName: string;
}

export default function InventoryPage() {
  const { can, settings, toast } = useAuth();
  const unit = settings.currency_unit || "تومان";

  const [products, setProducts] = useState<ProductSummary[]>([]);
  const [movements, setMovements] = useState<MovementRow[]>([]);
  const [totals, setTotals] = useState({ totalIn: 0, totalOut: 0, netQty: 0, totalValue: 0 });

  // Filters
  const [warehouseCode, setWarehouseCode] = useState("");
  const [movementType, setMovementType] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");

  // Transfer Form
  const [actionMode, setActionMode] = useState<"transfer" | "waste" | "adjustment_in">(
    "transfer"
  );
  const [productId, setProductId] = useState("");
  const [direction, setDirection] = useState<"central_to_club" | "club_to_central">(
    "central_to_club"
  );
  const [adjWarehouse, setAdjWarehouse] = useState<"central" | "game_club">("game_club");
  const [quantity, setQuantity] = useState("1");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const loadData = useCallback(async () => {
    const p = new URLSearchParams();
    if (warehouseCode) p.set("warehouseCode", warehouseCode);
    if (movementType) p.set("movementType", movementType);
    if (startDate) p.set("startDate", startDate);
    if (endDate) p.set("endDate", endDate);

    const [pRes, mRes] = await Promise.all([
      fetch("/api/products", { cache: "no-store" }),
      fetch(`/api/inventory/movements?${p.toString()}`, { cache: "no-store" }),
    ]);

    if (pRes.ok) {
      const pd = await pRes.json();
      setProducts(pd.products ?? []);
      if (!productId && pd.products?.[0]?.id) {
        setProductId(String(pd.products[0].id));
      }
    }
    if (mRes.ok) {
      const md = await mRes.json();
      setMovements(md.movements ?? []);
      setTotals(md.totals ?? { totalIn: 0, totalOut: 0, netQty: 0, totalValue: 0 });
    }
  }, [warehouseCode, movementType, startDate, endDate]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleAction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!productId) {
      toast("محصول را انتخاب کنید", "error");
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch("/api/inventory/transfer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: actionMode,
          productId: Number(productId),
          direction,
          warehouseCode: adjWarehouse,
          quantity: Number(quantity),
          notes,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast(data.error || "خطا در ثبت عملیات انبار", "error");
      } else {
        toast(data.message, "success");
        setQuantity("1");
        setNotes("");
        loadData();
      }
    } finally {
      setSubmitting(false);
    }
  };

  const selectedProd = products.find((p) => p.id === Number(productId));

  const movColumns: TableColumn<MovementRow>[] = [
    {
      key: "movementNumber",
      header: "شماره سند",
      exportValue: (r) => r.movementNumber,
      render: (r) => (
        <span className="font-mono text-xs text-red-400">
          {toPersianDigits(r.movementNumber)}
        </span>
      ),
    },
    {
      key: "productName",
      header: "محصول",
      sortable: true,
      sortValue: (r) => r.productName,
      exportValue: (r) => r.productName,
      render: (r) => (
        <Link
          href={`/products/${r.productId}`}
          className="font-bold hover:text-red-400 hover:underline"
        >
          {r.productName}
        </Link>
      ),
    },
    {
      key: "warehouseName",
      header: "انبار",
      exportValue: (r) => r.warehouseName,
      render: (r) => <span className="text-xs">{r.warehouseName}</span>,
    },
    {
      key: "movementType",
      header: "نوع عملیات",
      exportValue: (r) => MOV_LABELS[r.movementType] ?? r.movementType,
      render: (r) => (
        <span className="text-xs font-bold">
          {MOV_LABELS[r.movementType] ?? r.movementType}
        </span>
      ),
    },
    {
      key: "quantity",
      header: "تغییر موجودی",
      sortable: true,
      sortValue: (r) => r.quantity,
      exportValue: (r) => r.quantity,
      render: (r) => (
        <span
          className={`text-xs font-bold ${
            r.quantity > 0 ? "text-emerald-400" : "text-red-400"
          }`}
        >
          {r.quantity > 0 ? `+${formatNumberFa(r.quantity)}` : formatNumberFa(r.quantity)}{" "}
          {r.productUnit}
        </span>
      ),
    },
    {
      key: "balanceAfter",
      header: "موجودی پس از عملیات",
      exportValue: (r) => r.balanceAfter,
      render: (r) => <span className="text-xs font-bold">{formatNumberFa(r.balanceAfter)}</span>,
    },
    {
      key: "date",
      header: "تاریخ و ساعت",
      sortable: true,
      sortValue: (r) => new Date(r.movementDate).getTime(),
      exportValue: (r) => formatJalaliDateTime(r.movementDate),
      render: (r) => <span className="text-xs">{formatJalaliDateTime(r.movementDate)}</span>,
    },
    {
      key: "staff",
      header: "ثبت‌کننده",
      exportValue: (r) => r.staffName,
      render: (r) => <span className="text-xs">{r.staffName}</span>,
    },
    {
      key: "notes",
      header: "توضیحات",
      exportValue: (r) => r.notes ?? "",
      render: (r) => (
        <span className="text-xs text-[var(--text-secondary)]">{r.notes ?? "—"}</span>
      ),
    },
  ];

  const totalCentralVal = products.reduce((s, p) => s + p.centralValue, 0);
  const totalClubVal = products.reduce((s, p) => s + p.clubValue, 0);

  return (
    <AppShell>
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-red-600/15 text-red-500">
              <Warehouse className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-extrabold">مدیریت انبار مرکزی، گیم‌کلاب و گردش کالا</h1>
              <p className="text-xs text-[var(--text-secondary)]">
                انتقال کالا بین انبار مرکزی و یخچال گیم‌کلاب، ثبت ضایعات و رهگیری کامل گردش موجودی
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 text-xs">
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] px-3 py-2">
              ارزش انبار مرکزی: <strong>{formatToman(totalCentralVal, unit)}</strong>
            </div>
            <div className="rounded-xl border border-emerald-600/30 bg-[var(--bg-card)] px-3 py-2">
              ارزش انبار گیم‌کلاب:{" "}
              <strong className="text-emerald-400">{formatToman(totalClubVal, unit)}</strong>
            </div>
          </div>
        </div>

        {/* Action Card: Transfer or Waste/Adjustment */}
        {can("inventory", "create") && (
          <form
            onSubmit={handleAction}
            className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ArrowLeftRight className="h-4 w-4 text-red-500" />
                <h2 className="text-sm font-extrabold">عملیات انتقال کالا و تعدیل موجودی</h2>
              </div>
              <div className="flex gap-1.5">
                {[
                  { id: "transfer", label: "انتقال بین انبار مرکزی و گیم‌کلاب" },
                  { id: "waste", label: "ثبت ضایعات / کسری" },
                  { id: "adjustment_in", label: "تعدیل افزایشی" },
                ].map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setActionMode(m.id as typeof actionMode)}
                    className={`rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                      actionMode === m.id
                        ? "bg-red-600 text-white"
                        : "border border-[var(--border-subtle)] bg-[var(--bg-primary)] text-[var(--text-secondary)]"
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <div>
                <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                  انتخاب محصول *
                </label>
                <select
                  required
                  value={productId}
                  onChange={(e) => setProductId(e.target.value)}
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-xs"
                >
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.nameFa} (مرکزی: {p.centralQty} | کلاب: {p.clubQty})
                    </option>
                  ))}
                </select>
              </div>

              {actionMode === "transfer" ? (
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                    مسیر انتقال
                  </label>
                  <select
                    value={direction}
                    onChange={(e) =>
                      setDirection(e.target.value as "central_to_club" | "club_to_central")
                    }
                    className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-xs"
                  >
                    <option value="central_to_club">انبار مرکزی ← گیم‌کلاب</option>
                    <option value="club_to_central">گیم‌کلاب ← انبار مرکزی</option>
                  </select>
                </div>
              ) : (
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                    انبار هدف
                  </label>
                  <select
                    value={adjWarehouse}
                    onChange={(e) =>
                      setAdjWarehouse(e.target.value as "central" | "game_club")
                    }
                    className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-xs"
                  >
                    <option value="central">انبار مرکزی</option>
                    <option value="game_club">انبار گیم‌کلاب</option>
                  </select>
                </div>
              )}

              <div>
                <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                  تعداد{" "}
                  {selectedProd && actionMode === "transfer"
                    ? `(موجود: ${formatNumberFa(
                        direction === "central_to_club"
                          ? selectedProd.centralQty
                          : selectedProd.clubQty
                      )})`
                    : ""}
                </label>
                <input
                  type="number"
                  required
                  min={1}
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value)}
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-xs font-bold"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                  توضیحات {actionMode !== "transfer" ? "*" : ""}
                </label>
                <input
                  required={actionMode !== "transfer"}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="دلیل عملیات یا شرح انتقال..."
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-xs"
                />
              </div>

              <div className="flex items-end">
                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full rounded-xl bg-red-600 py-2 text-xs font-bold text-white hover:bg-red-700 disabled:opacity-50"
                >
                  {submitting ? "در حال ثبت..." : "تأیید و ثبت عملیات"}
                </button>
              </div>
            </div>
          </form>
        )}

        {/* Filters + Period Totals */}
        <div className="grid grid-cols-1 gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-3 sm:grid-cols-2 lg:grid-cols-4">
          <JalaliDatePicker value={startDate} onChange={setStartDate} placeholder="از تاریخ" />
          <JalaliDatePicker value={endDate} onChange={setEndDate} placeholder="تا تاریخ" />
          <select
            value={warehouseCode}
            onChange={(e) => setWarehouseCode(e.target.value)}
            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-xs"
          >
            <option value="">همه انبارها</option>
            <option value="central">انبار مرکزی</option>
            <option value="game_club">انبار گیم‌کلاب</option>
          </select>
          <select
            value={movementType}
            onChange={(e) => setMovementType(e.target.value)}
            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-xs"
          >
            <option value="">همه عملیات</option>
            {Object.entries(MOV_LABELS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-3 text-xs">
          <span>
            جمع ورودی دوره: <strong className="text-emerald-400">+{formatNumberFa(totals.totalIn)}</strong>
          </span>
          <span>
            جمع خروجی دوره: <strong className="text-red-400">-{formatNumberFa(totals.totalOut)}</strong>
          </span>
          <span>
            تغییر خالص دوره: <strong>{formatNumberFa(totals.netQty)}</strong>
          </span>
          <span className="flex items-center gap-1 text-[var(--text-secondary)] mr-auto">
            <AlertTriangle className="h-3.5 w-3.5 text-amber-400" />
            انتقال بین انبارها فروش یا درآمد محسوب نمی‌شود.
          </span>
        </div>

        <DataTable
          data={movements}
          columns={movColumns}
          searchPlaceholder="جستجوی نام محصول، کد یا شماره سند..."
          exportFilename="no1-inventory-movements"
          exportTitle="گزارش گردش موجودی کالا No1 Tech Club"
          footerSummary={[
            { label: "جمع ورودی", value: String(totals.totalIn) },
            { label: "جمع خروجی", value: String(totals.totalOut) },
          ]}
        />
      </div>
    </AppShell>
  );
}
