"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Plus, Trash2, Truck, X } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { useAuth } from "@/components/AuthProvider";
import { DataTable, TableColumn } from "@/components/DataTable";
import { formatToman, toPersianDigits } from "@/lib/jalali";

interface SupplierRow {
  id: number;
  name: string;
  phone: string;
  address: string | null;
  totalPurchased: number;
  totalPaid: number;
  remainingDebt: number;
  purchases: Array<{ id: number; purchaseNumber: string; finalAmount: number }>;
}

export default function SuppliersPage() {
  const { can, settings, toast } = useAuth();
  const unit = settings.currency_unit || "تومان";

  const [suppliers, setSuppliers] = useState<SupplierRow[]>([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);

  const loadSuppliers = useCallback(async () => {
    const res = await fetch("/api/suppliers", { cache: "no-store" });
    if (res.ok) {
      setSuppliers((await res.json()).suppliers ?? []);
    }
  }, []);

  useEffect(() => {
    loadSuppliers();
  }, [loadSuppliers]);

  const handleDeleteSupplier = async (s: SupplierRow) => {
    const reason = window.prompt(
      `حذف تأمین‌کننده «${s.name}» و انتقال به بایگانی حذف‌شده‌ها.\nدلیل حذف:`,
      "حذف تأمین‌کننده"
    );
    if (reason === null) return;
    const res = await fetch(`/api/suppliers/${s.id}`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reason: reason.trim() || "حذف تأمین‌کننده توسط کاربر" }),
    });
    const data = await res.json();
    if (!res.ok) toast(data.error || "خطا در حذف تأمین‌کننده", "error");
    else {
      toast(data.message, "success");
      loadSuppliers();
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch("/api/suppliers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, phone, address, notes }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast(data.error || "خطا در ثبت تأمین‌کننده", "error");
      } else {
        toast(data.message, "success");
        setModalOpen(false);
        setName("");
        setPhone("");
        setAddress("");
        setNotes("");
        loadSuppliers();
      }
    } finally {
      setSaving(false);
    }
  };

  const columns: TableColumn<SupplierRow>[] = [
    {
      key: "name",
      header: "نام تأمین‌کننده",
      sortable: true,
      sortValue: (r) => r.name,
      exportValue: (r) => r.name,
      render: (r) => <span className="font-bold">{r.name}</span>,
    },
    {
      key: "phone",
      header: "شماره تماس",
      exportValue: (r) => r.phone,
      render: (r) => <span className="text-xs">{toPersianDigits(r.phone)}</span>,
    },
    {
      key: "address",
      header: "آدرس",
      exportValue: (r) => r.address ?? "",
      render: (r) => (
        <span className="text-xs text-[var(--text-secondary)]">{r.address ?? "—"}</span>
      ),
    },
    {
      key: "totalPurchased",
      header: "کل خریدها",
      sortable: true,
      sortValue: (r) => r.totalPurchased,
      exportValue: (r) => r.totalPurchased,
      render: (r) => <span className="text-xs">{formatToman(r.totalPurchased, unit)}</span>,
    },
    {
      key: "totalPaid",
      header: "پرداخت‌شده",
      exportValue: (r) => r.totalPaid,
      render: (r) => (
        <span className="text-xs text-emerald-400">{formatToman(r.totalPaid, unit)}</span>
      ),
    },
    {
      key: "remainingDebt",
      header: "بدهی به تأمین‌کننده",
      sortable: true,
      sortValue: (r) => r.remainingDebt,
      exportValue: (r) => r.remainingDebt,
      render: (r) => (
        <span
          className={`text-xs font-bold ${
            r.remainingDebt > 0 ? "text-red-400" : "text-emerald-400"
          }`}
        >
          {formatToman(r.remainingDebt, unit)}
        </span>
      ),
    },
    {
      key: "actions",
      header: "عملیات",
      render: (r) =>
        can("suppliers", "delete") ? (
          <button
            onClick={() => handleDeleteSupplier(r)}
            className="rounded-lg border border-red-600/30 p-1.5 text-red-400 hover:bg-red-600 hover:text-white"
            title="حذف تأمین‌کننده (انتقال به بایگانی)"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        ) : null,
    },
  ];

  return (
    <AppShell>
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-red-600/15 text-red-500">
              <Truck className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-extrabold">مدیریت تأمین‌کنندگان</h1>
              <p className="text-xs text-[var(--text-secondary)]">
                سوابق خرید، پرداختی‌ها و مانده حساب بستانکاران تأمین کالا
              </p>
            </div>
          </div>

          {can("suppliers", "create") && (
            <button
              onClick={() => setModalOpen(true)}
              className="flex items-center gap-1.5 rounded-xl bg-red-600 px-4 py-2 text-xs font-bold text-white shadow hover:bg-red-700"
            >
              <Plus className="h-4 w-4" />
              ثبت تأمین‌کننده جدید
            </button>
          )}
        </div>

        <DataTable
          data={suppliers}
          columns={columns}
          searchPlaceholder="جستجوی نام یا شماره تأمین‌کننده..."
          exportFilename="no1-suppliers"
          exportTitle="لیست تأمین‌کنندگان No1 Tech Club"
        />
      </div>

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-6">
            <div className="mb-4 flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
              <h2 className="text-base font-extrabold">ثبت تأمین‌کننده جدید</h2>
              <button onClick={() => setModalOpen(false)}>
                <X className="h-5 w-5 text-[var(--text-secondary)]" />
              </button>
            </div>
            <form onSubmit={handleSave} className="space-y-3">
              <div>
                <label className="mb-1 block text-xs text-[var(--text-secondary)]">نام *</label>
                <input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                  شماره تماس *
                </label>
                <input
                  required
                  dir="ltr"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-left text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--text-secondary)]">آدرس</label>
                <input
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--text-secondary)]">توضیحات</label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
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
                  className="rounded-xl bg-red-600 px-5 py-2 text-xs font-bold text-white"
                >
                  {saving ? "در حال ثبت..." : "ذخیره"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </AppShell>
  );
}
