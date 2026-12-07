"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Edit2, Eye, Filter, Plus, Trash2, UserCheck, Users, X } from "lucide-react";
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

interface CustomerRow {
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
  createdByName: string | null;
  totalGameCharges: number;
  totalStoreCharges: number;
  totalPayments: number;
  currentDebt: number;
  creditBalance: number;
  visitCount: number;
  lastVisitAt: string | null;
}

export default function CustomersPage() {
  const { can, settings, toast } = useAuth();
  const unit = settings.currency_unit || "تومان";

  const [customers, setCustomers] = useState<CustomerRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [showFilters, setShowFilters] = useState(false);

  // Filters
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [gameCode, setGameCode] = useState("");
  const [debtStatus, setDebtStatus] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("");
  const [minPaid, setMinPaid] = useState("");
  const [minDebt, setMinDebt] = useState("");
  const [sortBy, setSortBy] = useState("newest");

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<CustomerRow | null>(null);
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [phone, setPhone] = useState("");
  const [birthDate, setBirthDate] = useState("");
  const [membershipDate, setMembershipDate] = useState(formatJalaliDateAscii(new Date()));
  const [referralSource, setReferralSource] = useState("");
  const [isStaff, setIsStaff] = useState(false);
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);

  const loadCustomers = useCallback(async () => {
    setLoading(true);
    try {
      const p = new URLSearchParams();
      if (startDate) p.set("startDate", startDate);
      if (endDate) p.set("endDate", endDate);
      if (gameCode) p.set("gameCode", gameCode);
      if (debtStatus) p.set("debtStatus", debtStatus);
      if (paymentMethod) p.set("paymentMethod", paymentMethod);
      if (minPaid) p.set("minPaid", minPaid);
      if (minDebt) p.set("minDebt", minDebt);
      if (sortBy) p.set("sortBy", sortBy);

      const res = await fetch(`/api/customers?${p.toString()}`, { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        setCustomers(data.customers ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, [startDate, endDate, gameCode, debtStatus, paymentMethod, minPaid, minDebt, sortBy]);

  useEffect(() => {
    loadCustomers();
  }, [loadCustomers]);

  const openCreateModal = () => {
    setEditing(null);
    setFirstName("");
    setLastName("");
    setPhone("");
    setBirthDate("");
    setMembershipDate(formatJalaliDateAscii(new Date()));
    setReferralSource("");
    setIsStaff(false);
    setNotes("");
    setModalOpen(true);
  };

  const handleDeleteCustomer = async (c: CustomerRow) => {
    const reason = window.prompt(
      `حذف مشتری «${c.firstName} ${c.lastName}» (${c.customerCode}) و انتقال به بایگانی حذف‌شده‌ها.\nدلیل حذف:`,
      "حذف مشتری"
    );
    if (reason === null) return;
    const res = await fetch(`/api/customers/${c.id}`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reason: reason.trim() || "حذف مشتری توسط کاربر" }),
    });
    const data = await res.json();
    if (!res.ok) toast(data.error || "خطا در حذف مشتری", "error");
    else {
      toast(data.message, "success");
      loadCustomers();
    }
  };

  const openEditModal = (c: CustomerRow) => {
    setEditing(c);
    setFirstName(c.firstName);
    setLastName(c.lastName);
    setPhone(c.phone);
    setBirthDate(c.birthDate ?? "");
    setMembershipDate(formatJalaliDateAscii(c.membershipDate));
    setReferralSource(c.referralSource ?? "");
    setIsStaff(c.isStaff);
    setNotes(c.notes ?? "");
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        firstName,
        lastName,
        phone,
        birthDate: birthDate || null,
        membershipDate,
        referralSource: referralSource || null,
        isStaff,
        notes: notes || null,
      };
      const res = await fetch(
        editing ? `/api/customers/${editing.id}` : "/api/customers",
        {
          method: editing ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        }
      );
      const data = await res.json();
      if (!res.ok) {
        toast(data.error || "خطا در ذخیره مشتری", "error");
      } else {
        toast(data.message || "با موفقیت ذخیره شد", "success");
        setModalOpen(false);
        loadCustomers();
      }
    } finally {
      setSaving(false);
    }
  };

  const columns: TableColumn<CustomerRow>[] = [
    {
      key: "customerCode",
      header: "شناسه",
      sortable: true,
      sortValue: (r) => r.customerCode,
      exportValue: (r) => r.customerCode,
      render: (r) => (
        <span className="font-mono text-xs font-bold text-red-400">
          {toPersianDigits(r.customerCode)}
        </span>
      ),
    },
    {
      key: "fullName",
      header: "نام و نام خانوادگی",
      sortable: true,
      sortValue: (r) => `${r.firstName} ${r.lastName}`,
      exportValue: (r) => `${r.firstName} ${r.lastName}`,
      render: (r) => (
        <div className="flex items-center gap-2">
          <Link
            href={`/customers/${r.id}`}
            className="font-bold text-[var(--text-primary)] hover:text-red-400 hover:underline"
          >
            {r.firstName} {r.lastName}
          </Link>
          {r.isStaff && (
            <span className="rounded-md bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-bold text-amber-400">
              پرسنل
            </span>
          )}
        </div>
      ),
    },
    {
      key: "phone",
      header: "شماره تماس",
      sortable: true,
      sortValue: (r) => r.phone,
      exportValue: (r) => r.phone,
      render: (r) => <span className="text-xs">{toPersianDigits(r.phone)}</span>,
    },
    {
      key: "membershipDate",
      header: "تاریخ عضویت",
      sortable: true,
      sortValue: (r) => new Date(r.membershipDate).getTime(),
      exportValue: (r) => formatJalaliDate(r.membershipDate),
      render: (r) => <span className="text-xs">{formatJalaliDate(r.membershipDate)}</span>,
    },
    {
      key: "visitCount",
      header: "مراجعه",
      sortable: true,
      sortValue: (r) => r.visitCount,
      exportValue: (r) => r.visitCount,
      render: (r) => <span className="text-xs">{formatNumberFa(r.visitCount)}</span>,
    },
    {
      key: "totalCharges",
      header: "مجموع خرید و بازی",
      sortable: true,
      sortValue: (r) => r.totalGameCharges + r.totalStoreCharges,
      exportValue: (r) => r.totalGameCharges + r.totalStoreCharges,
      render: (r) => (
        <span className="text-xs font-medium">
          {formatToman(r.totalGameCharges + r.totalStoreCharges, unit)}
        </span>
      ),
    },
    {
      key: "totalPayments",
      header: "پرداخت‌شده",
      sortable: true,
      sortValue: (r) => r.totalPayments,
      exportValue: (r) => r.totalPayments,
      render: (r) => (
        <span className="text-xs text-emerald-400">
          {formatToman(r.totalPayments, unit)}
        </span>
      ),
    },
    {
      key: "currentDebt",
      header: "وضعیت / بدهی",
      sortable: true,
      sortValue: (r) => r.currentDebt,
      exportValue: (r) => r.currentDebt,
      render: (r) =>
        r.currentDebt > 0 ? (
          <span className="rounded-lg bg-red-600/15 px-2 py-1 text-xs font-bold text-red-400">
            بدهکار: {formatToman(r.currentDebt, unit)}
          </span>
        ) : r.creditBalance > 0 ? (
          <span className="rounded-lg bg-emerald-600/15 px-2 py-1 text-xs font-bold text-emerald-400">
            بستانکار: {formatToman(r.creditBalance, unit)}
          </span>
        ) : (
          <span className="rounded-lg bg-zinc-700/30 px-2 py-1 text-xs text-zinc-400">
            تسویه‌شده
          </span>
        ),
    },
    {
      key: "actions",
      header: "عملیات",
      render: (r) => (
        <div className="flex items-center gap-1.5">
          <Link
            href={`/customers/${r.id}`}
            className="rounded-lg border border-[var(--border-subtle)] p-1.5 text-[var(--text-secondary)] hover:border-red-500/50 hover:text-red-400"
            title="پرونده اختصاصی مشتری"
          >
            <Eye className="h-3.5 w-3.5" />
          </Link>
          {can("customers", "edit") && (
            <button
              onClick={() => openEditModal(r)}
              className="rounded-lg border border-[var(--border-subtle)] p-1.5 text-[var(--text-secondary)] hover:border-red-500/50 hover:text-white"
              title="ویرایش"
            >
              <Edit2 className="h-3.5 w-3.5" />
            </button>
          )}
          {can("customers", "delete") && (
            <button
              onClick={() => handleDeleteCustomer(r)}
              className="rounded-lg border border-red-600/30 p-1.5 text-red-400 hover:bg-red-600 hover:text-white"
              title="حذف مشتری (انتقال به بایگانی)"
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
              <Users className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-extrabold">باشگاه مشتریان (CRM)</h1>
              <p className="text-xs text-[var(--text-secondary)]">
                ثبت، جستجو، فیلتر پیشرفته و مدیریت پرونده مالی و بازی مشتریان
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => setShowFilters((s) => !s)}
              className="flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] px-3 py-2 text-xs font-bold hover:border-red-500/50"
            >
              <Filter className="h-4 w-4 text-red-500" />
              فیلتر پیشرفته و مرتب‌سازی
            </button>
            {can("customers", "create") && (
              <button
                onClick={openCreateModal}
                className="flex items-center gap-1.5 rounded-xl bg-red-600 px-4 py-2 text-xs font-bold text-white shadow hover:bg-red-700"
              >
                <Plus className="h-4 w-4" />
                ثبت مشتری جدید
              </button>
            )}
          </div>
        </div>

        {/* Advanced Filter Panel */}
        {showFilters && (
          <div className="grid grid-cols-1 gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:grid-cols-2 lg:grid-cols-4">
            <JalaliDatePicker
              label="تاریخ عضویت از"
              value={startDate}
              onChange={setStartDate}
            />
            <JalaliDatePicker
              label="تاریخ عضویت تا"
              value={endDate}
              onChange={setEndDate}
            />
            <div>
              <label className="mb-1 block text-xs text-[var(--text-secondary)]">نوع بازی</label>
              <select
                value={gameCode}
                onChange={(e) => setGameCode(e.target.value)}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-xs"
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
            </div>
            <div>
              <label className="mb-1 block text-xs text-[var(--text-secondary)]">وضعیت حساب</label>
              <select
                value={debtStatus}
                onChange={(e) => setDebtStatus(e.target.value)}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-xs"
              >
                <option value="">همه مشتریان</option>
                <option value="debtor">مشتریان بدهکار</option>
                <option value="settled">مشتریان تسویه‌شده</option>
                <option value="creditor">مشتریان بستانکار</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs text-[var(--text-secondary)]">روش پرداخت</label>
              <select
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value)}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-xs"
              >
                <option value="">همه روش‌ها</option>
                <option value="cash">نقدی</option>
                <option value="pos">کارتخوان</option>
                <option value="card_to_card">کارت به کارت</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                حداقل پرداختی (تومان)
              </label>
              <input
                type="number"
                value={minPaid}
                onChange={(e) => setMinPaid(e.target.value)}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                حداقل بدهی (تومان)
              </label>
              <input
                type="number"
                value={minDebt}
                onChange={(e) => setMinDebt(e.target.value)}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-[var(--text-secondary)]">مرتب‌سازی</label>
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value)}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-xs"
              >
                <option value="newest">جدیدترین مشتری</option>
                <option value="highest_paid">بیشترین پرداخت</option>
                <option value="highest_debt">بیشترین بدهی</option>
                <option value="most_visits">بیشترین مراجعه</option>
              </select>
            </div>
          </div>
        )}

        <DataTable
          data={customers}
          columns={columns}
          searchPlaceholder="جستجوی نام، نام خانوادگی، شماره تماس یا شناسه..."
          exportFilename="no1-customers"
          exportTitle="گزارش لیست مشتریان No1 Tech Club"
          emptyMessage={loading ? "در حال بارگذاری..." : "هنوز مشتری ثبت نشده است."}
        />
      </div>

      {/* Create / Edit Customer Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-lg rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-6 shadow-2xl">
            <div className="mb-4 flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
              <h2 className="text-base font-extrabold">
                {editing ? "ویرایش اطلاعات مشتری" : "ثبت مشتری جدید"}
              </h2>
              <button
                onClick={() => setModalOpen(false)}
                className="rounded-lg p-1 text-[var(--text-secondary)] hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                    نام *
                  </label>
                  <input
                    required
                    value={firstName}
                    onChange={(e) => setFirstName(e.target.value)}
                    className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-sm outline-none focus:border-red-500"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                    نام خانوادگی *
                  </label>
                  <input
                    required
                    value={lastName}
                    onChange={(e) => setLastName(e.target.value)}
                    className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-sm outline-none focus:border-red-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                    شماره تماس یکتا *
                  </label>
                  <input
                    required
                    dir="ltr"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="09123456789"
                    className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-left text-sm outline-none focus:border-red-500"
                  />
                </div>
                <JalaliDatePicker
                  label="تاریخ عضویت"
                  value={membershipDate}
                  onChange={setMembershipDate}
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <JalaliDatePicker
                  label="تاریخ تولد (اختیاری)"
                  value={birthDate}
                  onChange={setBirthDate}
                />
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                    منبع آشنایی با مجموعه (اختیاری)
                  </label>
                  <input
                    value={referralSource}
                    onChange={(e) => setReferralSource(e.target.value)}
                    placeholder="اینستاگرام، دوستان، تابلو..."
                    className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-sm outline-none focus:border-red-500"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] p-2.5 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={isStaff}
                  onChange={(e) => setIsStaff(e.target.checked)}
                  className="accent-red-600"
                />
                <UserCheck className="h-4 w-4 text-amber-400" />
                <span>این شخص پرسنل مجموعه است (اعمال خودکار نرخ پرسنلی در فروشگاه)</span>
              </label>

              <div>
                <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                  توضیحات
                </label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-sm outline-none focus:border-red-500"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-xl border border-[var(--border-subtle)] px-4 py-2 text-xs font-bold"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-xl bg-red-600 px-5 py-2 text-xs font-bold text-white hover:bg-red-700 disabled:opacity-50"
                >
                  {saving ? "در حال ذخیره..." : editing ? "ذخیره تغییرات" : "ثبت مشتری"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </AppShell>
  );
}
