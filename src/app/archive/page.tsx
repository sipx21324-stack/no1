"use client";

import React, { useCallback, useEffect, useState } from "react";
import { ArchiveRestore, Eye, Filter, Trash2, X } from "lucide-react";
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

interface ArchivedItem {
  uid: string;
  entityType: string;
  entityTypeFa: string;
  entityId: number;
  codeOrNumber: string;
  title: string;
  subtitle: string;
  amount: number | null;
  deletedAt: string;
  deletedBy: number | null;
  deletedByName: string;
  deleteReason: string;
  canRestore: boolean;
  details: Record<string, unknown>;
}

interface StaffOption {
  id: number;
  username: string;
  fullName: string | null;
}

const ENTITY_OPTIONS = [
  { id: "", label: "همه موارد حذف‌شده" },
  { id: "invoice", label: "فاکتورهای فروش" },
  { id: "game_session", label: "سرویس‌های بازی" },
  { id: "product", label: "محصولات" },
  { id: "product_category", label: "دسته‌بندی محصولات" },
  { id: "customer", label: "مشتریان باشگاه" },
  { id: "expense", label: "هزینه‌ها" },
  { id: "purchase", label: "خریدهای کالا" },
  { id: "supplier", label: "تأمین‌کنندگان" },
  { id: "manual_income", label: "درآمدهای متفرقه" },
  { id: "sms_template", label: "متن‌های آماده پیامک" },
];

export default function DeletedArchivePage() {
  const { can, settings, toast } = useAuth();
  const unit = settings.currency_unit || "تومان";

  const [items, setItems] = useState<ArchivedItem[]>([]);
  const [countsByType, setCountsByType] = useState<Record<string, number>>({});
  const [staffUsers, setStaffUsers] = useState<StaffOption[]>([]);
  const [loading, setLoading] = useState(true);

  // Filters
  const [entityType, setEntityType] = useState("");
  const [deletedBy, setDeletedBy] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");

  // Detail modal
  const [detailItem, setDetailItem] = useState<ArchivedItem | null>(null);
  const [restoring, setRestoring] = useState(false);

  const loadArchive = useCallback(async () => {
    setLoading(true);
    try {
      const p = new URLSearchParams();
      if (entityType) p.set("entityType", entityType);
      if (deletedBy) p.set("deletedBy", deletedBy);
      if (startDate) p.set("startDate", startDate);
      if (endDate) p.set("endDate", endDate);
      const res = await fetch(`/api/archive?${p.toString()}`, { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        setItems(data.items ?? []);
        setCountsByType(data.countsByType ?? {});
        setStaffUsers(data.staffUsers ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, [entityType, deletedBy, startDate, endDate]);

  useEffect(() => {
    loadArchive();
  }, [loadArchive]);

  const handleRestore = async (item: ArchivedItem) => {
    if (!window.confirm(`آیا مطمئن هستید که «${item.title}» از بایگانی بازیابی شود؟`)) {
      return;
    }
    setRestoring(true);
    try {
      const res = await fetch("/api/archive", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          entityType: item.entityType,
          entityId: item.entityId,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast(data.error || "خطا در بازیابی", "error");
      } else {
        toast(data.message, "success");
        setDetailItem(null);
        loadArchive();
      }
    } finally {
      setRestoring(false);
    }
  };

  const columns: TableColumn<ArchivedItem>[] = [
    {
      key: "entityTypeFa",
      header: "نوع بخش",
      sortable: true,
      sortValue: (r) => r.entityTypeFa,
      exportValue: (r) => r.entityTypeFa,
      render: (r) => (
        <span className="rounded-lg bg-red-600/15 px-2 py-1 text-[11px] font-bold text-red-400 whitespace-nowrap">
          {r.entityTypeFa}
        </span>
      ),
    },
    {
      key: "codeOrNumber",
      header: "کد / شماره",
      sortable: true,
      sortValue: (r) => r.codeOrNumber,
      exportValue: (r) => r.codeOrNumber,
      render: (r) => (
        <span className="font-mono text-xs text-[var(--text-secondary)]">
          {toPersianDigits(r.codeOrNumber)}
        </span>
      ),
    },
    {
      key: "title",
      header: "عنوان و خلاصه مشخصات",
      sortable: true,
      sortValue: (r) => r.title,
      exportValue: (r) => `${r.title} - ${r.subtitle}`,
      render: (r) => (
        <div className="text-xs max-w-md">
          <div className="font-bold text-[var(--text-primary)]">{toPersianDigits(r.title)}</div>
          <div className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
            {toPersianDigits(r.subtitle)}
          </div>
        </div>
      ),
    },
    {
      key: "amount",
      header: "مبلغ / ارزش",
      sortable: true,
      sortValue: (r) => r.amount ?? 0,
      exportValue: (r) => r.amount ?? "",
      render: (r) => (
        <span className="text-xs font-bold">
          {r.amount !== null ? formatToman(r.amount, unit) : "—"}
        </span>
      ),
    },
    {
      key: "deletedBy",
      header: "حذف‌کننده و تاریخ حذف",
      sortable: true,
      sortValue: (r) => new Date(r.deletedAt).getTime(),
      exportValue: (r) => `${r.deletedByName} (${formatJalaliDateTime(r.deletedAt)})`,
      render: (r) => (
        <div className="text-xs">
          <div className="font-medium">{r.deletedByName}</div>
          <div className="text-[10px] text-[var(--text-secondary)]">
            {formatJalaliDateTime(r.deletedAt)}
          </div>
        </div>
      ),
    },
    {
      key: "deleteReason",
      header: "دلیل حذف",
      exportValue: (r) => r.deleteReason,
      render: (r) => (
        <span className="text-xs text-amber-300">{toPersianDigits(r.deleteReason)}</span>
      ),
    },
    {
      key: "actions",
      header: "عملیات",
      render: (r) => (
        <div className="flex items-center gap-1.5">
          <button
            onClick={() => setDetailItem(r)}
            className="flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-[11px] font-bold hover:border-red-500/60"
          >
            <Eye className="h-3.5 w-3.5 text-red-400" />
            جزئیات کامل
          </button>
          {r.canRestore && can("archive", "edit") && (
            <button
              onClick={() => handleRestore(r)}
              className="flex items-center gap-1 rounded-lg bg-emerald-600/15 px-2.5 py-1.5 text-[11px] font-bold text-emerald-400 hover:bg-emerald-600 hover:text-white"
            >
              <ArchiveRestore className="h-3.5 w-3.5" />
              بازیابی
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
              <Trash2 className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-extrabold">بایگانی حذف‌شده‌ها</h1>
              <p className="text-xs text-[var(--text-secondary)]">
                نگهداری شفاف تمام فاکتورها، بازی‌ها، محصولات، دسته‌بندی‌ها، مشتریان، هزینه‌ها و اسناد حذف‌شده با جزئیات کامل و فیلتر
              </p>
            </div>
          </div>

          <div className="rounded-xl border border-red-600/30 bg-red-600/10 px-4 py-2 text-xs">
            مجموع موارد بایگانی‌شده:{" "}
            <strong className="text-red-400">
              {formatNumberFa(
                Object.values(countsByType).reduce((s, n) => s + n, 0)
              )}
            </strong>{" "}
            مورد
          </div>
        </div>

        {/* Quick Category Filter Chips */}
        <div className="flex flex-wrap gap-2">
          {ENTITY_OPTIONS.map((opt) => {
            const cnt =
              opt.id === ""
                ? Object.values(countsByType).reduce((s, n) => s + n, 0)
                : countsByType[opt.id] ?? 0;
            return (
              <button
                key={opt.id || "all"}
                onClick={() => setEntityType(opt.id)}
                className={`flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                  entityType === opt.id
                    ? "border-red-500 bg-red-600 text-white"
                    : "border-[var(--border-subtle)] bg-[var(--bg-card)] text-[var(--text-secondary)] hover:text-white"
                }`}
              >
                <span>{opt.label}</span>
                <span className="rounded-md bg-black/25 px-1.5 py-0.5 text-[10px]">
                  {formatNumberFa(cnt)}
                </span>
              </button>
            );
          })}
        </div>

        {/* Filter Bar */}
        <div className="grid grid-cols-1 gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="mb-1 flex items-center gap-1 text-xs text-[var(--text-secondary)]">
              <Filter className="h-3.5 w-3.5 text-red-500" />
              نوع مورد حذف‌شده
            </label>
            <select
              value={entityType}
              onChange={(e) => setEntityType(e.target.value)}
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-xs"
            >
              {ENTITY_OPTIONS.map((o) => (
                <option key={o.id || "all"} value={o.id}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs text-[var(--text-secondary)]">
              کاربر حذف‌کننده
            </label>
            <select
              value={deletedBy}
              onChange={(e) => setDeletedBy(e.target.value)}
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-xs"
            >
              <option value="">همه کاربران</option>
              {staffUsers.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.fullName ? `${u.fullName} (${u.username})` : u.username}
                </option>
              ))}
            </select>
          </div>

          <JalaliDatePicker
            label="تاریخ حذف از"
            value={startDate}
            onChange={setStartDate}
          />
          <JalaliDatePicker
            label="تاریخ حذف تا"
            value={endDate}
            onChange={setEndDate}
          />
        </div>

        <DataTable
          data={items}
          columns={columns}
          searchPlaceholder="جستجو در کد، عنوان، مشخصات یا دلیل حذف..."
          exportFilename="no1-deleted-archive"
          exportTitle="گزارش بایگانی حذف‌شده‌ها No1 Tech Club"
          emptyMessage={
            loading ? "در حال بارگذاری بایگانی..." : "مورد حذف‌شده‌ای با این فیلتر یافت نشد."
          }
        />
      </div>

      {/* Full Details Modal */}
      {detailItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-6 shadow-2xl">
            <div className="mb-4 flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
              <div>
                <span className="rounded-lg bg-red-600/15 px-2 py-0.5 text-[11px] font-bold text-red-400">
                  {detailItem.entityTypeFa}
                </span>
                <h2 className="mt-1 text-base font-extrabold">
                  {toPersianDigits(detailItem.title)}
                </h2>
              </div>
              <button
                onClick={() => setDetailItem(null)}
                className="rounded-lg p-1 text-[var(--text-secondary)] hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mb-4 grid grid-cols-1 gap-2 rounded-xl border border-red-500/30 bg-red-950/15 p-3 text-xs sm:grid-cols-3">
              <div>
                <span className="text-[var(--text-secondary)]">حذف‌کننده: </span>
                <strong>{detailItem.deletedByName}</strong>
              </div>
              <div>
                <span className="text-[var(--text-secondary)]">زمان حذف: </span>
                <strong>{formatJalaliDateTime(detailItem.deletedAt)}</strong>
              </div>
              <div>
                <span className="text-[var(--text-secondary)]">دلیل حذف: </span>
                <strong className="text-amber-300">
                  {toPersianDigits(detailItem.deleteReason)}
                </strong>
              </div>
            </div>

            <div className="space-y-2.5 text-xs">
              {Object.entries(detailItem.details).map(([k, v]) => {
                if (Array.isArray(v)) {
                  return (
                    <div
                      key={k}
                      className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] p-3"
                    >
                      <div className="mb-2 font-bold text-red-400">
                        {k.replace(/_/g, " ")} ({formatNumberFa(v.length)} مورد)
                      </div>
                      {v.length === 0 ? (
                        <div className="text-[var(--text-secondary)]">—</div>
                      ) : (
                        <div className="space-y-1.5">
                          {v.map((entry, idx) => (
                            <div
                              key={idx}
                              className="flex flex-wrap gap-3 rounded-lg bg-[var(--bg-card)] px-2.5 py-1.5"
                            >
                              {Object.entries(entry as Record<string, unknown>).map(
                                ([ek, ev]) => (
                                  <span key={ek}>
                                    <span className="text-[var(--text-secondary)]">
                                      {ek.replace(/_/g, " ")}:{" "}
                                    </span>
                                    <strong>
                                      {typeof ev === "number"
                                        ? formatNumberFa(ev)
                                        : toPersianDigits(String(ev ?? "—"))}
                                    </strong>
                                  </span>
                                )
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                }

                const formattedVal =
                  v === null || v === undefined || v === ""
                    ? "—"
                    : typeof v === "number"
                    ? k.includes("تعداد") || k.includes("مدت") || k.includes("شناسه") || k.includes("حداقل")
                      ? formatNumberFa(v)
                      : formatToman(v, unit)
                    : k.includes("تاریخ")
                    ? formatJalaliDateTime(String(v))
                    : toPersianDigits(String(v));

                return (
                  <div
                    key={k}
                    className="flex items-center justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2"
                  >
                    <span className="text-[var(--text-secondary)]">{k.replace(/_/g, " ")}</span>
                    <span className="font-bold">{formattedVal}</span>
                  </div>
                );
              })}
            </div>

            <div className="mt-5 flex justify-end gap-2">
              {detailItem.canRestore && can("archive", "edit") && (
                <button
                  onClick={() => handleRestore(detailItem)}
                  disabled={restoring}
                  className="flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  <ArchiveRestore className="h-4 w-4" />
                  {restoring ? "در حال بازیابی..." : "بازیابی به لیست فعال"}
                </button>
              )}
              <button
                onClick={() => setDetailItem(null)}
                className="rounded-xl border border-[var(--border-subtle)] px-4 py-2 text-xs font-bold"
              >
                بستن
              </button>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
