"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeftRight, Edit2, Eye, FolderKanban, Package, Plus, Trash2, X } from "lucide-react";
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

interface ProductRow {
  id: number;
  sku: string;
  barcode: string | null;
  nameFa: string;
  categoryId: number | null;
  categoryName: string;
  imageUrl: string | null;
  unit: string;
  purchasePrice: number;
  regularSellPrice: number;
  staffSellPrice: number;
  minStockAlert: number;
  nearestExpiryDate: string | null;
  isActive: boolean;
  description: string | null;
  centralQty: number;
  clubQty: number;
  totalQty: number;
  centralValue: number;
  clubValue: number;
  totalValue: number;
  regularUnitProfit: number;
  staffUnitProfit: number;
  regularMarginPct: number;
  totalSoldQty: number;
  totalSalesProfit: number;
  isLowStock: boolean;
  isOutOfStock: boolean;
  isExpiringSoon: boolean;
}

interface Category {
  id: number;
  nameFa: string;
  description?: string | null;
  productCount?: number;
}

export default function ProductsPage() {
  const { can, settings, toast } = useAuth();
  const unit = settings.currency_unit || "تومان";

  const [products, setProducts] = useState<ProductRow[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);

  const [catFilter, setCatFilter] = useState("");
  const [stockFilter, setStockFilter] = useState("");

  // Create / Edit Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ProductRow | null>(null);
  const [nameFa, setNameFa] = useState("");
  const [sku, setSku] = useState("");
  const [barcode, setBarcode] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [prodUnit, setProdUnit] = useState("عدد");
  const [purchasePrice, setPurchasePrice] = useState("");
  const [regularSellPrice, setRegularSellPrice] = useState("");
  const [staffSellPrice, setStaffSellPrice] = useState("");
  const [minStockAlert, setMinStockAlert] = useState("5");
  const [nearestExpiryDate, setNearestExpiryDate] = useState("");
  const [initialCentralStock, setInitialCentralStock] = useState("0");
  const [description, setDescription] = useState("");
  const [imageUrl, setImageUrl] = useState("");
  const [saving, setSaving] = useState(false);

  // Transfer Modal
  const [transferProd, setTransferProd] = useState<ProductRow | null>(null);
  const [transferDirection, setTransferDirection] = useState<
    "central_to_club" | "club_to_central"
  >("central_to_club");
  const [transferQty, setTransferQty] = useState("1");
  const [transferNotes, setTransferNotes] = useState("");
  const [transferring, setTransferring] = useState(false);

  // Category Management Modal
  const [catModalOpen, setCatModalOpen] = useState(false);
  const [catDetails, setCatDetails] = useState<Category[]>([]);
  const [newCatName, setNewCatName] = useState("");
  const [newCatDesc, setNewCatDesc] = useState("");
  const [savingCat, setSavingCat] = useState(false);

  const loadProducts = useCallback(async () => {
    setLoading(true);
    try {
      const p = new URLSearchParams();
      if (catFilter) p.set("categoryId", catFilter);
      if (stockFilter) p.set("stockFilter", stockFilter);
      const [res, catRes] = await Promise.all([
        fetch(`/api/products?${p.toString()}`, { cache: "no-store" }),
        fetch("/api/categories", { cache: "no-store" }),
      ]);
      if (res.ok) {
        const data = await res.json();
        setProducts(data.products ?? []);
        setCategories(data.categories ?? []);
      }
      if (catRes.ok) {
        const cd = await catRes.json();
        setCatDetails(cd.categories ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, [catFilter, stockFilter]);

  useEffect(() => {
    loadProducts();
  }, [loadProducts]);

  const handleDeleteProduct = async (p: ProductRow) => {
    const reason = window.prompt(
      `آیا مطمئن هستید که محصول «${p.nameFa}» حذف و به بایگانی منتقل شود؟\nدلیل حذف (اختیاری):`,
      "حذف محصول"
    );
    if (reason === null) return;
    const res = await fetch(`/api/products/${p.id}`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reason: reason.trim() || "حذف محصول توسط کاربر" }),
    });
    const data = await res.json();
    if (!res.ok) toast(data.error || "خطا در حذف محصول", "error");
    else {
      toast(data.message, "success");
      loadProducts();
    }
  };

  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCatName.trim()) return;
    setSavingCat(true);
    try {
      const res = await fetch("/api/categories", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nameFa: newCatName.trim(), description: newCatDesc.trim() || null }),
      });
      const data = await res.json();
      if (!res.ok) toast(data.error || "خطا در ثبت دسته‌بندی", "error");
      else {
        toast(data.message, "success");
        setNewCatName("");
        setNewCatDesc("");
        loadProducts();
      }
    } finally {
      setSavingCat(false);
    }
  };

  const handleDeleteCategory = async (c: Category) => {
    const reason = window.prompt(
      `حذف دسته‌بندی «${c.nameFa}» و انتقال به بایگانی حذف‌شده‌ها.\nدلیل حذف:`,
      "حذف دسته‌بندی"
    );
    if (reason === null) return;
    const res = await fetch(`/api/categories/${c.id}`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reason: reason.trim() || "حذف دسته‌بندی توسط کاربر" }),
    });
    const data = await res.json();
    if (!res.ok) toast(data.error || "خطا در حذف دسته‌بندی", "error");
    else {
      toast(data.message, "success");
      loadProducts();
    }
  };

  const openCreateModal = () => {
    setEditing(null);
    setNameFa("");
    setSku("");
    setBarcode("");
    setCategoryId(categories[0]?.id ? String(categories[0].id) : "");
    setProdUnit("عدد");
    setPurchasePrice("");
    setRegularSellPrice("");
    setStaffSellPrice("");
    setMinStockAlert("5");
    setNearestExpiryDate("");
    setInitialCentralStock("0");
    setDescription("");
    setImageUrl("");
    setModalOpen(true);
  };

  const openEditModal = (p: ProductRow) => {
    setEditing(p);
    setNameFa(p.nameFa);
    setSku(p.sku);
    setBarcode(p.barcode ?? "");
    setCategoryId(p.categoryId ? String(p.categoryId) : "");
    setProdUnit(p.unit);
    setPurchasePrice(String(p.purchasePrice));
    setRegularSellPrice(String(p.regularSellPrice));
    setStaffSellPrice(String(p.staffSellPrice));
    setMinStockAlert(String(p.minStockAlert));
    setNearestExpiryDate(
      p.nearestExpiryDate ? formatJalaliDateAscii(p.nearestExpiryDate) : ""
    );
    setDescription(p.description ?? "");
    setImageUrl(p.imageUrl ?? "");
    setModalOpen(true);
  };

  const handleImageFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 1024 * 1024) {
      toast("حجم تصویر نباید بیشتر از ۱ مگابایت باشد", "error");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") setImageUrl(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        nameFa,
        sku: sku || undefined,
        barcode: barcode || null,
        categoryId: categoryId ? Number(categoryId) : null,
        unit: prodUnit,
        purchasePrice: Number(purchasePrice) || 0,
        regularSellPrice: Number(regularSellPrice) || 0,
        staffSellPrice: Number(staffSellPrice || regularSellPrice) || 0,
        minStockAlert: Number(minStockAlert) || 5,
        nearestExpiryDate: nearestExpiryDate || null,
        initialCentralStock: editing ? undefined : Number(initialCentralStock) || 0,
        description: description || null,
        imageUrl: imageUrl || null,
      };
      const res = await fetch(
        editing ? `/api/products/${editing.id}` : "/api/products",
        {
          method: editing ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        }
      );
      const data = await res.json();
      if (!res.ok) {
        toast(data.error || "خطا در ذخیره محصول", "error");
      } else {
        toast(data.message, "success");
        setModalOpen(false);
        loadProducts();
      }
    } finally {
      setSaving(false);
    }
  };

  const handleTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!transferProd) return;
    setTransferring(true);
    try {
      const res = await fetch("/api/inventory/transfer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "transfer",
          productId: transferProd.id,
          direction: transferDirection,
          quantity: Number(transferQty),
          notes: transferNotes,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast(data.error || "خطا در انتقال کالا", "error");
      } else {
        toast(data.message, "success");
        setTransferProd(null);
        setTransferQty("1");
        setTransferNotes("");
        loadProducts();
      }
    } finally {
      setTransferring(false);
    }
  };

  const columns: TableColumn<ProductRow>[] = [
    {
      key: "sku",
      header: "کد محصول",
      sortable: true,
      sortValue: (r) => r.sku,
      exportValue: (r) => r.sku,
      render: (r) => (
        <span className="font-mono text-xs text-red-400">{toPersianDigits(r.sku)}</span>
      ),
    },
    {
      key: "nameFa",
      header: "نام محصول",
      sortable: true,
      sortValue: (r) => r.nameFa,
      exportValue: (r) => r.nameFa,
      render: (r) => (
        <div className="flex items-center gap-2">
          {r.imageUrl && (
            <img
              src={r.imageUrl}
              alt={r.nameFa}
              className="h-8 w-8 rounded-lg object-cover border border-[var(--border-subtle)]"
            />
          )}
          <div>
            <Link
              href={`/products/${r.id}`}
              className="font-bold text-[var(--text-primary)] hover:text-red-400 hover:underline"
            >
              {r.nameFa}
            </Link>
            <div className="text-[10px] text-[var(--text-secondary)]">{r.categoryName}</div>
          </div>
        </div>
      ),
    },
    {
      key: "prices",
      header: "قیمت خرید / عادی / پرسنلی",
      exportValue: (r) => `${r.purchasePrice} / ${r.regularSellPrice} / ${r.staffSellPrice}`,
      render: (r) => (
        <div className="text-[11px] space-y-0.5">
          <div>خرید: {formatToman(r.purchasePrice, unit)}</div>
          <div className="font-bold text-emerald-400">
            عادی: {formatToman(r.regularSellPrice, unit)}
          </div>
          <div className="text-amber-400">
            پرسنلی: {formatToman(r.staffSellPrice, unit)}
          </div>
        </div>
      ),
    },
    {
      key: "profit",
      header: "سود واحد و حاشیه سود",
      sortable: true,
      sortValue: (r) => r.regularUnitProfit,
      exportValue: (r) => `${r.regularUnitProfit} (${r.regularMarginPct}%)`,
      render: (r) => (
        <div className="text-xs">
          <div className="font-bold text-emerald-400">
            {formatToman(r.regularUnitProfit, unit)}
          </div>
          <div className="text-[10px] text-[var(--text-secondary)]">
            حاشیه سود: {toPersianDigits(r.regularMarginPct)}٪ | پرسنلی:{" "}
            {formatToman(r.staffUnitProfit, "")}
          </div>
        </div>
      ),
    },
    {
      key: "stock",
      header: "انبار مرکزی / گیم‌کلاب / کل",
      sortable: true,
      sortValue: (r) => r.totalQty,
      exportValue: (r) => `مرکزی: ${r.centralQty} | کلاب: ${r.clubQty} | کل: ${r.totalQty}`,
      render: (r) => (
        <div className="text-xs space-y-0.5">
          <div>انبار مرکزی: {formatNumberFa(r.centralQty)} {r.unit}</div>
          <div className={r.clubQty <= r.minStockAlert ? "font-bold text-red-400" : "text-emerald-400"}>
            گیم‌کلاب: {formatNumberFa(r.clubQty)} {r.unit}
          </div>
          <div className="font-bold">مجموع: {formatNumberFa(r.totalQty)} {r.unit}</div>
        </div>
      ),
    },
    {
      key: "value",
      header: "ارزش موجودی و سود کل",
      sortable: true,
      sortValue: (r) => r.totalValue,
      exportValue: (r) => r.totalValue,
      render: (r) => (
        <div className="text-[11px]">
          <div>ارزش کل: {formatToman(r.totalValue, unit)}</div>
          <div className="text-emerald-400">
            سود فروش‌ها: {formatToman(r.totalSalesProfit, unit)}
          </div>
          {r.nearestExpiryDate && (
            <div className={r.isExpiringSoon ? "text-red-400 font-bold" : "text-[var(--text-secondary)]"}>
              انقضا: {formatJalaliDate(r.nearestExpiryDate)}
            </div>
          )}
        </div>
      ),
    },
    {
      key: "actions",
      header: "عملیات",
      render: (r) => (
        <div className="flex flex-wrap items-center gap-1.5">
          {can("inventory", "create") && (
            <button
              onClick={() => {
                setTransferProd(r);
                setTransferDirection("central_to_club");
                setTransferQty("1");
              }}
              className="flex items-center gap-1 rounded-lg bg-red-600/15 px-2.5 py-1.5 text-[11px] font-bold text-red-400 hover:bg-red-600 hover:text-white"
            >
              <ArrowLeftRight className="h-3 w-3" />
              انتقال به گیم‌کلاب
            </button>
          )}
          <Link
            href={`/products/${r.id}`}
            className="rounded-lg border border-[var(--border-subtle)] p-1.5 text-[var(--text-secondary)] hover:text-white"
            title="پرونده محصول و گردش کالا"
          >
            <Eye className="h-3.5 w-3.5" />
          </Link>
          {can("products", "edit") && (
            <button
              onClick={() => openEditModal(r)}
              className="rounded-lg border border-[var(--border-subtle)] p-1.5 text-[var(--text-secondary)] hover:text-white"
              title="ویرایش محصول"
            >
              <Edit2 className="h-3.5 w-3.5" />
            </button>
          )}
          {can("products", "delete") && (
            <button
              onClick={() => handleDeleteProduct(r)}
              className="rounded-lg border border-red-600/30 p-1.5 text-red-400 hover:bg-red-600 hover:text-white"
              title="حذف محصول (انتقال به بایگانی)"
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
              <Package className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-extrabold">مدیریت محصولات یخچال و فروشگاه</h1>
              <p className="text-xs text-[var(--text-secondary)]">
                قیمت‌گذاری عادی و پرسنلی، محاسبه خودکار سود و حاشیه سود، موجودی انبار مرکزی و گیم‌کلاب
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => setCatModalOpen(true)}
              className="flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] px-3.5 py-2 text-xs font-bold hover:border-red-500/50"
            >
              <FolderKanban className="h-4 w-4 text-red-500" />
              مدیریت و حذف دسته‌بندی‌ها
            </button>
            {can("products", "create") && (
              <button
                onClick={openCreateModal}
                className="flex items-center gap-1.5 rounded-xl bg-red-600 px-4 py-2 text-xs font-bold text-white shadow hover:bg-red-700"
              >
                <Plus className="h-4 w-4" />
                تعریف محصول جدید
              </button>
            )}
          </div>
        </div>

        {/* Filters */}
        <div className="flex flex-wrap gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-3">
          <select
            value={catFilter}
            onChange={(e) => setCatFilter(e.target.value)}
            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-xs"
          >
            <option value="">همه دسته‌بندی‌ها</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nameFa}
              </option>
            ))}
          </select>

          <select
            value={stockFilter}
            onChange={(e) => setStockFilter(e.target.value)}
            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-xs"
          >
            <option value="">همه وضعیت‌های موجودی</option>
            <option value="low">کم‌موجودی</option>
            <option value="out">ناموجود (اتمام موجودی)</option>
            <option value="expiring">نزدیک به تاریخ انقضا</option>
          </select>
        </div>

        <DataTable
          data={products}
          columns={columns}
          searchPlaceholder="جستجوی نام محصول، کد SKU یا بارکد..."
          exportFilename="no1-products"
          exportTitle="لیست محصولات و سودآوری No1 Tech Club"
          emptyMessage={loading ? "در حال بارگذاری..." : "هنوز محصولی تعریف نشده است."}
        />
      </div>

      {/* Create / Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-2xl max-h-[92vh] overflow-y-auto rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-6">
            <div className="mb-4 flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
              <h2 className="text-base font-extrabold">
                {editing ? "ویرایش محصول و قیمت‌ها" : "تعریف محصول جدید"}
              </h2>
              <button onClick={() => setModalOpen(false)}>
                <X className="h-5 w-5 text-[var(--text-secondary)]" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                    نام محصول *
                  </label>
                  <input
                    required
                    value={nameFa}
                    onChange={(e) => setNameFa(e.target.value)}
                    className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                    دسته‌بندی
                  </label>
                  <select
                    value={categoryId}
                    onChange={(e) => setCategoryId(e.target.value)}
                    className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-sm"
                  >
                    <option value="">بدون دسته‌بندی</option>
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.nameFa}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                    کد محصول (SKU)
                  </label>
                  <input
                    dir="ltr"
                    disabled={Boolean(editing)}
                    value={sku}
                    onChange={(e) => setSku(e.target.value)}
                    placeholder="اختیاری (تولید خودکار)"
                    className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-left text-xs disabled:opacity-60"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                    بارکد (اختیاری)
                  </label>
                  <input
                    dir="ltr"
                    value={barcode}
                    onChange={(e) => setBarcode(e.target.value)}
                    className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-left text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                    واحد شمارش
                  </label>
                  <input
                    value={prodUnit}
                    onChange={(e) => setProdUnit(e.target.value)}
                    className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                    قیمت خرید (تومان) *
                  </label>
                  <input
                    type="number"
                    required
                    min={0}
                    value={purchasePrice}
                    onChange={(e) => setPurchasePrice(e.target.value)}
                    className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                    قیمت فروش عادی (تومان) *
                  </label>
                  <input
                    type="number"
                    required
                    min={0}
                    value={regularSellPrice}
                    onChange={(e) => setRegularSellPrice(e.target.value)}
                    className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                    قیمت فروش پرسنلی (تومان) *
                  </label>
                  <input
                    type="number"
                    required
                    min={0}
                    value={staffSellPrice}
                    onChange={(e) => setStaffSellPrice(e.target.value)}
                    className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                    حداقل موجودی هشدار
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={minStockAlert}
                    onChange={(e) => setMinStockAlert(e.target.value)}
                    className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-sm"
                  />
                </div>
                <JalaliDatePicker
                  label="نزدیک‌ترین تاریخ انقضا (اختیاری)"
                  value={nearestExpiryDate}
                  onChange={setNearestExpiryDate}
                />
                {!editing && (
                  <div>
                    <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                      موجودی اولیه انبار مرکزی
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={initialCentralStock}
                      onChange={(e) => setInitialCentralStock(e.target.value)}
                      className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-sm"
                    />
                  </div>
                )}
              </div>

              <div>
                <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                  تصویر محصول (اختیاری - آپلود یا لینک)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleImageFile}
                    className="text-xs text-[var(--text-secondary)]"
                  />
                  {imageUrl && (
                    <img
                      src={imageUrl}
                      alt="preview"
                      className="h-10 w-10 rounded-lg object-cover border border-[var(--border-subtle)]"
                    />
                  )}
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                  توضیحات
                </label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-sm"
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
                  disabled={saving}
                  className="rounded-xl bg-red-600 px-5 py-2 text-xs font-bold text-white hover:bg-red-700 disabled:opacity-50"
                >
                  {saving ? "در حال ذخیره..." : "ذخیره محصول"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Category Management Modal */}
      {catModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-6">
            <div className="mb-4 flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
              <h3 className="text-base font-extrabold">مدیریت دسته‌بندی محصولات</h3>
              <button onClick={() => setCatModalOpen(false)}>
                <X className="h-5 w-5 text-[var(--text-secondary)]" />
              </button>
            </div>

            {can("products", "create") && (
              <form onSubmit={handleCreateCategory} className="mb-4 space-y-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] p-3">
                <div className="text-xs font-bold text-red-400">افزودن دسته‌بندی جدید</div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <input
                    required
                    value={newCatName}
                    onChange={(e) => setNewCatName(e.target.value)}
                    placeholder="نام دسته‌بندی *"
                    className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] px-3 py-2 text-xs"
                  />
                  <input
                    value={newCatDesc}
                    onChange={(e) => setNewCatDesc(e.target.value)}
                    placeholder="توضیحات (اختیاری)"
                    className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] px-3 py-2 text-xs"
                  />
                </div>
                <button
                  type="submit"
                  disabled={savingCat}
                  className="rounded-xl bg-red-600 px-4 py-1.5 text-xs font-bold text-white"
                >
                  {savingCat ? "در حال ثبت..." : "+ ثبت دسته‌بندی"}
                </button>
              </form>
            )}

            <div className="space-y-2">
              {catDetails.length === 0 ? (
                <div className="py-4 text-center text-xs text-[var(--text-secondary)]">
                  دسته‌بندی فعالی وجود ندارد.
                </div>
              ) : (
                catDetails.map((c) => (
                  <div
                    key={c.id}
                    className="flex items-center justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2.5 text-xs"
                  >
                    <div>
                      <div className="font-bold">{c.nameFa}</div>
                      <div className="text-[10px] text-[var(--text-secondary)]">
                        تعداد محصول: {formatNumberFa(c.productCount ?? 0)}
                        {c.description ? ` | ${c.description}` : ""}
                      </div>
                    </div>
                    {can("products", "delete") && (
                      <button
                        type="button"
                        onClick={() => handleDeleteCategory(c)}
                        className="flex items-center gap-1 rounded-lg border border-red-600/30 px-2.5 py-1 text-[11px] font-bold text-red-400 hover:bg-red-600 hover:text-white"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        حذف
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Transfer Between Central & Game Club Modal */}
      {transferProd && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-6">
            <div className="mb-4 flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
              <h3 className="text-base font-extrabold">
                انتقال کالا: {transferProd.nameFa}
              </h3>
              <button onClick={() => setTransferProd(null)}>
                <X className="h-5 w-5 text-[var(--text-secondary)]" />
              </button>
            </div>

            <form onSubmit={handleTransfer} className="space-y-3">
              <div className="grid grid-cols-2 gap-2 rounded-xl bg-[var(--bg-primary)] p-3 text-xs">
                <div>
                  انبار مرکزی:{" "}
                  <strong className="text-amber-400">
                    {formatNumberFa(transferProd.centralQty)} {transferProd.unit}
                  </strong>
                </div>
                <div>
                  انبار گیم‌کلاب:{" "}
                  <strong className="text-emerald-400">
                    {formatNumberFa(transferProd.clubQty)} {transferProd.unit}
                  </strong>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                  مسیر انتقال
                </label>
                <select
                  value={transferDirection}
                  onChange={(e) =>
                    setTransferDirection(
                      e.target.value as "central_to_club" | "club_to_central"
                    )
                  }
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-sm"
                >
                  <option value="central_to_club">
                    انتقال از انبار مرکزی به انبار گیم‌کلاب
                  </option>
                  <option value="club_to_central">
                    انتقال معکوس از گیم‌کلاب به انبار مرکزی
                  </option>
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                  تعداد انتقالی (حداکثر:{" "}
                  {formatNumberFa(
                    transferDirection === "central_to_club"
                      ? transferProd.centralQty
                      : transferProd.clubQty
                  )}
                  )
                </label>
                <input
                  type="number"
                  required
                  min={1}
                  max={
                    transferDirection === "central_to_club"
                      ? transferProd.centralQty
                      : transferProd.clubQty
                  }
                  value={transferQty}
                  onChange={(e) => setTransferQty(e.target.value)}
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-sm font-bold"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                  توضیحات
                </label>
                <input
                  value={transferNotes}
                  onChange={(e) => setTransferNotes(e.target.value)}
                  placeholder="مثلاً شارژ یخچال شیفت عصر"
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-xs"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setTransferProd(null)}
                  className="rounded-xl border border-[var(--border-subtle)] px-4 py-2 text-xs"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  disabled={transferring}
                  className="rounded-xl bg-red-600 px-5 py-2 text-xs font-bold text-white"
                >
                  {transferring ? "در حال انتقال..." : "تأیید و انتقال کالا"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </AppShell>
  );
}
