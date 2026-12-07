"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowRight, Package, ShoppingBag, TrendingUp } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { useAuth } from "@/components/AuthProvider";
import { JalaliDatePicker } from "@/components/JalaliDatePicker";
import {
  formatJalaliDateTime,
  formatNumberFa,
  formatToman,
  toPersianDigits,
} from "@/lib/jalali";

const MOVEMENT_LABELS: Record<string, string> = {
  purchase_in: "خرید و ورود به انبار",
  transfer_to_club: "انتقال به گیم‌کلاب",
  transfer_to_central: "بازگشت به انبار مرکزی",
  sale_out: "فروش فروشگاه",
  sale_return: "مرجوعی / لغو فاکتور",
  waste: "ضایعات / کسری",
  adjustment_in: "تعدیل افزایشی",
  adjustment_out: "تعدیل کاهشی",
};

interface ProductProfileData {
  product: {
    id: number;
    sku: string;
    barcode: string | null;
    nameFa: string;
    categoryName: string;
    unit: string;
    purchasePrice: number;
    regularSellPrice: number;
    staffSellPrice: number;
    regularUnitProfit: number;
    staffUnitProfit: number;
    centralQty: number;
    clubQty: number;
    totalQty: number;
    totalSoldAllTime: number;
    totalProfitAllTime: number;
  };
  movements: Array<{
    id: number;
    movementNumber: string;
    warehouseCode: string;
    warehouseName: string;
    movementType: string;
    quantity: number;
    balanceAfter: number;
    unitCost: number;
    notes: string | null;
    movementDate: string;
    staffName: string;
  }>;
  movementSummary: {
    openingStock: number;
    purchasedQty: number;
    centralInQty: number;
    transferredToClubQty: number;
    returnedFromClubQty: number;
    soldQty: number;
    saleReturnedQty: number;
    wasteQty: number;
    closingStock: number;
  };
  buyers: Array<{
    invoiceId: number;
    invoiceNumber: string;
    invoiceDate: string;
    isStaffSale: boolean;
    status: string;
    customerId: number;
    firstName: string;
    lastName: string;
    phone: string;
    quantity: number;
    unitPriceSnapshot: number;
    lineTotal: number;
    lineProfit: number;
  }>;
}

export default function ProductProfilePage() {
  const params = useParams<{ id: string }>();
  const { settings } = useAuth();
  const unit = settings.currency_unit || "تومان";

  const [data, setData] = useState<ProductProfileData | null>(null);
  const [loading, setLoading] = useState(true);
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [movementType, setMovementType] = useState("");
  const [warehouseCode, setWarehouseCode] = useState("");

  const loadProduct = useCallback(async () => {
    setLoading(true);
    try {
      const p = new URLSearchParams();
      if (startDate) p.set("startDate", startDate);
      if (endDate) p.set("endDate", endDate);
      if (movementType) p.set("movementType", movementType);
      if (warehouseCode) p.set("warehouseCode", warehouseCode);
      const res = await fetch(`/api/products/${params.id}?${p.toString()}`, {
        cache: "no-store",
      });
      if (res.ok) setData(await res.json());
    } finally {
      setLoading(false);
    }
  }, [params.id, startDate, endDate, movementType, warehouseCode]);

  useEffect(() => {
    loadProduct();
  }, [loadProduct]);

  if (loading && !data) {
    return (
      <AppShell>
        <div className="py-12 text-center text-sm text-[var(--text-secondary)]">
          در حال بارگذاری پرونده محصول...
        </div>
      </AppShell>
    );
  }

  if (!data) {
    return (
      <AppShell>
        <div className="py-12 text-center text-sm text-red-400">محصول یافت نشد.</div>
      </AppShell>
    );
  }

  const { product, movements, movementSummary, buyers } = data;
  const totalMovIn = movements.reduce((s, m) => s + (m.quantity > 0 ? m.quantity : 0), 0);
  const totalMovOut = movements.reduce(
    (s, m) => s + (m.quantity < 0 ? Math.abs(m.quantity) : 0),
    0
  );

  return (
    <AppShell>
      <div className="space-y-5">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4">
          <div className="flex items-center gap-3">
            <Link
              href="/products"
              className="rounded-xl border border-[var(--border-subtle)] p-2 text-[var(--text-secondary)] hover:text-white"
            >
              <ArrowRight className="h-4 w-4" />
            </Link>
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-red-600/15 text-red-500">
              <Package className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-lg font-extrabold">
                {product.nameFa}{" "}
                <span className="font-mono text-xs text-red-400">
                  ({toPersianDigits(product.sku)})
                </span>
              </h1>
              <p className="text-xs text-[var(--text-secondary)]">
                دسته‌بندی: {product.categoryName} | واحد: {product.unit}
              </p>
            </div>
          </div>
        </div>

        {/* Summary KPI Cards */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-3.5">
            <div className="text-[11px] text-[var(--text-secondary)]">قیمت خرید فعلی</div>
            <div className="mt-1 text-sm font-extrabold">
              {formatToman(product.purchasePrice, unit)}
            </div>
          </div>
          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-3.5">
            <div className="text-[11px] text-[var(--text-secondary)]">فروش عادی / پرسنلی</div>
            <div className="mt-1 text-xs font-bold text-emerald-400">
              {formatToman(product.regularSellPrice, "")} /{" "}
              {formatToman(product.staffSellPrice, unit)}
            </div>
          </div>
          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-3.5">
            <div className="text-[11px] text-[var(--text-secondary)]">سود هر واحد (عادی)</div>
            <div className="mt-1 text-sm font-extrabold text-emerald-400">
              {formatToman(product.regularUnitProfit, unit)}
            </div>
          </div>
          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-3.5">
            <div className="text-[11px] text-[var(--text-secondary)]">موجودی مرکزی / کلاب</div>
            <div className="mt-1 text-sm font-extrabold">
              {formatNumberFa(product.centralQty)} /{" "}
              <span className="text-red-400">{formatNumberFa(product.clubQty)}</span>
            </div>
          </div>
          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-3.5">
            <div className="text-[11px] text-[var(--text-secondary)]">مجموع فروش (تعداد)</div>
            <div className="mt-1 text-sm font-extrabold">
              {formatNumberFa(product.totalSoldAllTime)} {product.unit}
            </div>
          </div>
          <div className="rounded-2xl border border-emerald-600/30 bg-[var(--bg-card)] p-3.5">
            <div className="text-[11px] text-[var(--text-secondary)]">مجموع سود حاصل</div>
            <div className="mt-1 text-sm font-extrabold text-emerald-400">
              {formatToman(product.totalProfitAllTime, unit)}
            </div>
          </div>
        </div>

        {/* Date & Movement Filters */}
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
            <option value="">همه عملیات گردش کالا</option>
            {Object.entries(MOVEMENT_LABELS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </div>

        {/* Period Summary Bar */}
        <div className="grid grid-cols-2 gap-2.5 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 text-xs sm:grid-cols-4 lg:grid-cols-9">
          <div>
            <div className="text-[10px] text-[var(--text-secondary)]">موجودی ابتدا</div>
            <div className="font-bold">{formatNumberFa(movementSummary.openingStock)}</div>
          </div>
          <div>
            <div className="text-[10px] text-[var(--text-secondary)]">خریداری‌شده</div>
            <div className="font-bold text-emerald-400">
              {formatNumberFa(movementSummary.purchasedQty)}
            </div>
          </div>
          <div>
            <div className="text-[10px] text-[var(--text-secondary)]">ورود به انبار</div>
            <div className="font-bold">{formatNumberFa(movementSummary.centralInQty)}</div>
          </div>
          <div>
            <div className="text-[10px] text-[var(--text-secondary)]">انتقال به کلاب</div>
            <div className="font-bold text-amber-400">
              {formatNumberFa(movementSummary.transferredToClubQty)}
            </div>
          </div>
          <div>
            <div className="text-[10px] text-[var(--text-secondary)]">برگشت از کلاب</div>
            <div className="font-bold">{formatNumberFa(movementSummary.returnedFromClubQty)}</div>
          </div>
          <div>
            <div className="text-[10px] text-[var(--text-secondary)]">فروخته‌شده</div>
            <div className="font-bold text-red-400">
              {formatNumberFa(movementSummary.soldQty)}
            </div>
          </div>
          <div>
            <div className="text-[10px] text-[var(--text-secondary)]">مرجوعی فروش</div>
            <div className="font-bold">{formatNumberFa(movementSummary.saleReturnedQty)}</div>
          </div>
          <div>
            <div className="text-[10px] text-[var(--text-secondary)]">ضایعات / کسری</div>
            <div className="font-bold text-red-300">
              {formatNumberFa(movementSummary.wasteQty)}
            </div>
          </div>
          <div>
            <div className="text-[10px] text-[var(--text-secondary)]">موجودی انتهای دوره</div>
            <div className="font-extrabold text-emerald-400">
              {formatNumberFa(movementSummary.closingStock)}
            </div>
          </div>
        </div>

        {/* Movements Table */}
        <div className="space-y-2">
          <h2 className="flex items-center gap-2 text-sm font-extrabold">
            <TrendingUp className="h-4 w-4 text-red-500" />
            جدول گردش کالا
          </h2>
          <div className="overflow-x-auto rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)]">
            <table className="w-full text-right text-xs">
              <thead className="border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]">
                <tr>
                  <th className="p-3">شماره سند</th>
                  <th className="p-3">تاریخ و ساعت</th>
                  <th className="p-3">انبار</th>
                  <th className="p-3">نوع عملیات</th>
                  <th className="p-3">تغییر تعداد</th>
                  <th className="p-3">مانده انبار</th>
                  <th className="p-3">ثبت‌کننده</th>
                  <th className="p-3">توضیحات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {movements.map((m) => (
                  <tr key={m.id} className="hover:bg-[var(--bg-elevated)]/40">
                    <td className="p-3 font-mono">{toPersianDigits(m.movementNumber)}</td>
                    <td className="p-3">{formatJalaliDateTime(m.movementDate)}</td>
                    <td className="p-3">{m.warehouseName}</td>
                    <td className="p-3 font-bold">
                      {MOVEMENT_LABELS[m.movementType] ?? m.movementType}
                    </td>
                    <td
                      className={`p-3 font-bold ${
                        m.quantity > 0 ? "text-emerald-400" : "text-red-400"
                      }`}
                    >
                      {m.quantity > 0 ? `+${formatNumberFa(m.quantity)}` : formatNumberFa(m.quantity)}
                    </td>
                    <td className="p-3 font-bold">{formatNumberFa(m.balanceAfter)}</td>
                    <td className="p-3">{m.staffName}</td>
                    <td className="p-3 text-[var(--text-secondary)]">{m.notes ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="border-t border-[var(--border-subtle)] bg-[var(--bg-elevated)] font-bold">
                <tr>
                  <td colSpan={4} className="p-3">
                    جمع کل دوره:
                  </td>
                  <td className="p-3 text-emerald-400">
                    ورودی: +{formatNumberFa(totalMovIn)} | خروجی: -{formatNumberFa(totalMovOut)}
                  </td>
                  <td colSpan={3} className="p-3">
                    موجودی فعلی کل: {formatNumberFa(product.totalQty)} {product.unit}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>

        {/* Buyers of This Product */}
        <div className="space-y-2">
          <h2 className="flex items-center gap-2 text-sm font-extrabold">
            <ShoppingBag className="h-4 w-4 text-red-500" />
            خریداران این محصول
          </h2>
          <div className="overflow-x-auto rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)]">
            <table className="w-full text-right text-xs">
              <thead className="border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]">
                <tr>
                  <th className="p-3">نام مشتری</th>
                  <th className="p-3">تاریخ خرید</th>
                  <th className="p-3">تعداد</th>
                  <th className="p-3">قیمت فروش</th>
                  <th className="p-3">نوع مشتری</th>
                  <th className="p-3">شماره فاکتور</th>
                  <th className="p-3">وضعیت تسویه</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {buyers.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-6 text-center text-[var(--text-secondary)]">
                      هنوز فروشی برای این محصول ثبت نشده است.
                    </td>
                  </tr>
                ) : (
                  buyers.map((b, idx) => (
                    <tr key={`${b.invoiceId}-${idx}`} className="hover:bg-[var(--bg-elevated)]/40">
                      <td className="p-3">
                        <Link
                          href={`/customers/${b.customerId}`}
                          className="font-bold text-red-400 hover:underline"
                        >
                          {b.firstName} {b.lastName}
                        </Link>
                      </td>
                      <td className="p-3">{formatJalaliDateTime(b.invoiceDate)}</td>
                      <td className="p-3 font-bold">{formatNumberFa(b.quantity)}</td>
                      <td className="p-3">{formatToman(b.unitPriceSnapshot, unit)}</td>
                      <td className="p-3">
                        {b.isStaffSale ? "پرسنل" : "مشتری عادی"}
                      </td>
                      <td className="p-3 font-mono">
                        <Link
                          href={`/invoices/${b.invoiceId}`}
                          className="text-red-400 hover:underline"
                        >
                          {toPersianDigits(b.invoiceNumber)}
                        </Link>
                      </td>
                      <td className="p-3">
                        {b.status === "settled"
                          ? "تسویه‌شده"
                          : b.status === "cancelled"
                          ? "لغوشده"
                          : "دارای مانده بدهی"}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
