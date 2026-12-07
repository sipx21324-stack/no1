"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  Download,
  FileJson,
  RefreshCw,
  Upload,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { useAuth } from "@/components/AuthProvider";
import { formatJalaliDateTime, formatNumberFa, toPersianDigits } from "@/lib/jalali";

const TABLE_LABELS: Record<string, string> = {
  users: "کاربران و پرسنل",
  roles: "نقش‌های دسترسی",
  customers: "مشتریان باشگاه",
  customerBalances: "تراز مالی مشتریان",
  gameSessions: "سانس‌ها و خدمات بازی",
  productCategories: "دسته‌بندی محصولات",
  products: "محصولات",
  stockBalances: "موجودی انبارها",
  stockBatches: "محموله‌های خرید (FIFO)",
  suppliers: "تأمین‌کنندگان",
  purchases: "فاکتورهای خرید",
  inventoryMovements: "گردش کالا",
  invoices: "فاکتورهای فروش",
  invoiceItems: "اقلام فاکتورها",
  payments: "پرداخت‌ها و استردادها",
  expenses: "هزینه‌ها",
  manualIncomes: "سایر درآمدها",
  cashAccounts: "صندوق‌ها و حساب‌ها",
  cashTransactions: "گردش نقدی صندوق‌ها",
  accountingJournals: "اسناد حسابداری",
  accountingJournalEntries: "ردیف‌های اسناد کل",
  shifts: "گزارش شیفت‌ها",
  smsTemplates: "الگوهای پیامک",
  smsMessages: "پیامک‌های ارسالی",
  notifications: "اعلان‌ها",
  auditLogs: "گزارش تغییرات (Audit)",
  systemSettings: "تنظیمات سیستم",
};

interface ParsedBackupPreview {
  fileName: string;
  fileSizeKb: number;
  version?: string;
  exportedAt?: string;
  exportedBy?: string;
  counts: Record<string, number>;
  rawJson: unknown;
}

export default function BackupPage() {
  const { user, can, refreshUser, toast } = useAuth();
  const [liveCounts, setLiveCounts] = useState<Record<string, number>>({});
  const [totalRecords, setTotalRecords] = useState(0);
  const [downloading, setDownloading] = useState(false);

  const [preview, setPreview] = useState<ParsedBackupPreview | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [restoreResult, setRestoreResult] = useState<Record<string, number> | null>(null);

  const loadMeta = useCallback(async () => {
    const res = await fetch("/api/backup?metaOnly=1", { cache: "no-store" });
    if (res.ok) {
      const d = await res.json();
      setLiveCounts(d.counts ?? {});
      setTotalRecords(d.totalRecords ?? 0);
    }
  }, []);

  useEffect(() => {
    loadMeta();
  }, [loadMeta]);

  const handleDownloadBackup = async () => {
    setDownloading(true);
    try {
      const res = await fetch("/api/backup", { cache: "no-store" });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        toast(err.error || "خطا در دریافت نسخه پشتیبان", "error");
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `no1-tech-club-backup-${Date.now()}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      toast("فایل بک‌آپ کامل با موفقیت دانلود شد", "success");
    } finally {
      setDownloading(false);
    }
  };

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setRestoreResult(null);
    try {
      const text = await file.text();
      const json = JSON.parse(text);
      if (!json?.tables || typeof json.tables !== "object") {
        toast("ساختار فایل بک‌آپ معتبر نیست", "error");
        return;
      }
      const counts: Record<string, number> = {};
      for (const [k, v] of Object.entries(json.tables as Record<string, unknown>)) {
        counts[k] = Array.isArray(v) ? v.length : 0;
      }
      setPreview({
        fileName: file.name,
        fileSizeKb: Math.max(1, Math.round(file.size / 1024)),
        version: json.version,
        exportedAt: json.exportedAt,
        exportedBy: json.exportedBy,
        counts,
        rawJson: json,
      });
    } catch {
      toast("فایل انتخاب‌شده یک فایل JSON معتبر نیست", "error");
    } finally {
      e.target.value = "";
    }
  };

  const handleConfirmRestore = async () => {
    if (!preview) return;
    if (
      !window.confirm(
        "توجه: با بازیابی بک‌آپ، تمام داده‌های فعلی دیتابیس با اطلاعات و جزئیات داخل فایل بک‌آپ جایگزین می‌شوند. آیا ادامه می‌دهید؟"
      )
    ) {
      return;
    }
    setRestoring(true);
    try {
      const res = await fetch("/api/backup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(preview.rawJson),
      });
      const data = await res.json();
      if (!res.ok) {
        toast(data.error || "خطا در بازیابی بک‌آپ", "error");
      } else {
        toast(data.message, "success");
        setRestoreResult(data.summary ?? preview.counts);
        setPreview(null);
        await loadMeta();
        await refreshUser();
      }
    } finally {
      setRestoring(false);
    }
  };

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-red-600/15 text-red-500">
              <Database className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-extrabold">پشتیبان‌گیری و بازیابی کامل اطلاعات (بک‌آپ)</h1>
              <p className="text-xs text-[var(--text-secondary)]">
                تهیه نسخه پشتیبان از کل دیتابیس و بازیابی کامل تمامی اطلاعات، فاکتورها، موجودی‌ها، مشتریان و اسناد مالی
              </p>
            </div>
          </div>

          <button
            onClick={loadMeta}
            className="flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] px-3 py-2 text-xs font-bold hover:border-red-500/50"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            بروزرسانی آمار دیتابیس
          </button>
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {/* Card 1: Full Export Backup */}
          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-extrabold text-emerald-400">
                ۱. گرفتن بک‌آپ از کل اطلاعات سیستم
              </h2>
              <span className="rounded-lg bg-emerald-600/15 px-2.5 py-1 text-xs font-bold text-emerald-400">
                کل رکوردها: {formatNumberFa(totalRecords)}
              </span>
            </div>

            <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
              با کلیک روی دکمه زیر، تمام اطلاعات مجموعه شامل مشتریان، خدمات بازی، فاکتورهای فروشگاه، محصولات، دسته‌بندی‌ها، موجودی انبار مرکزی و گیم‌کلاب، حسابداری و دفتر کل، شیفت‌ها، پیامک‌ها، تنظیمات و تاریخچه حذف‌شده‌ها در یک فایل JSON کامل ذخیره می‌شود.
            </p>

            <div className="grid grid-cols-2 gap-2 max-h-64 overflow-y-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] p-3 text-xs">
              {Object.entries(TABLE_LABELS).map(([k, label]) => (
                <div
                  key={k}
                  className="flex items-center justify-between rounded-lg bg-[var(--bg-card)] px-2.5 py-1.5"
                >
                  <span className="text-[var(--text-secondary)]">{label}</span>
                  <strong className="text-emerald-400">
                    {formatNumberFa(liveCounts[k] ?? 0)}
                  </strong>
                </div>
              ))}
            </div>

            {can("backup", "export") && (
              <button
                onClick={handleDownloadBackup}
                disabled={downloading}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 py-3 text-sm font-bold text-white shadow hover:bg-emerald-700 disabled:opacity-50"
              >
                <Download className="h-4 w-4" />
                {downloading
                  ? "در حال آماده‌سازی فایل بک‌آپ..."
                  : "دانلود بک‌آپ کامل کل اطلاعات (JSON)"}
              </button>
            )}
          </div>

          {/* Card 2: Upload & Full Restore */}
          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-6 space-y-4">
            <h2 className="text-base font-extrabold text-red-400">
              ۲. آپلود بک‌آپ و بازیابی کل اطلاعات و جزئیات
            </h2>

            <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
              فایل بک‌آپ قبلی خود (.json) را انتخاب و آپلود کنید. پس از بررسی محتویات فایل و تأیید نهایی شما، تمام جداول دیتابیس، شناسه‌ها، موجودی‌ها، بدهی‌ها و اسناد مالی به‌صورت کامل به حالت زمان بک‌آپ بازگردانده می‌شوند.
            </p>

            {user?.roleSlug !== "super_admin" ? (
              <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-xs text-amber-300">
                برای امنیت مالی سیستم، بازیابی کامل بک‌آپ فقط با دسترسی مدیر اصلی (Super Admin) امکان‌پذیر است.
              </div>
            ) : (
              <>
                <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-red-600/40 bg-[var(--bg-primary)] p-6 text-center transition hover:border-red-500 hover:bg-red-950/10">
                  <Upload className="h-8 w-8 text-red-500" />
                  <span className="text-sm font-bold">
                    انتخاب یا کشیدن فایل بک‌آپ (.json)
                  </span>
                  <span className="text-[11px] text-[var(--text-secondary)]">
                    فقط فایل‌های استاندارد خروجی گرفته شده از همین سیستم
                  </span>
                  <input
                    type="file"
                    accept="application/json,.json"
                    onChange={handleFileSelect}
                    className="hidden"
                  />
                </label>

                {preview && (
                  <div className="space-y-3 rounded-2xl border border-amber-500/40 bg-amber-950/15 p-4 text-xs">
                    <div className="flex items-center gap-2 font-bold text-amber-300">
                      <FileJson className="h-4 w-4" />
                      <span>پیش‌نمایش فایل بک‌آپ: {preview.fileName}</span>
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-[11px] text-[var(--text-secondary)]">
                      <div>تاریخ تهیه: {formatJalaliDateTime(preview.exportedAt)}</div>
                      <div>تهیه‌کننده: {preview.exportedBy ?? "—"}</div>
                      <div>نسخه فایل: {toPersianDigits(preview.version ?? "1.0")}</div>
                      <div>حجم: {formatNumberFa(preview.fileSizeKb)} کیلوبایت</div>
                    </div>

                    <div className="grid grid-cols-2 gap-1.5 max-h-44 overflow-y-auto rounded-xl bg-[var(--bg-card)] p-2.5 text-[11px]">
                      {Object.entries(preview.counts).map(([k, v]) => (
                        <div key={k} className="flex justify-between px-1.5 py-0.5">
                          <span className="text-[var(--text-secondary)]">
                            {TABLE_LABELS[k] ?? k}:
                          </span>
                          <strong className="text-white">{formatNumberFa(v)}</strong>
                        </div>
                      ))}
                    </div>

                    <div className="flex items-center gap-2 rounded-xl bg-red-600/15 p-2.5 text-[11px] text-red-300">
                      <AlertTriangle className="h-4 w-4 shrink-0" />
                      <span>
                        تأیید بازیابی، تمام اطلاعات فعلی را با محتویات این فایل جایگزین می‌کند.
                      </span>
                    </div>

                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={handleConfirmRestore}
                        disabled={restoring}
                        className="flex-1 rounded-xl bg-red-600 py-2.5 text-xs font-bold text-white hover:bg-red-700 disabled:opacity-50"
                      >
                        {restoring
                          ? "در حال بازیابی کامل دیتابیس..."
                          : "تأیید و بازیابی کامل همه اطلاعات"}
                      </button>
                      <button
                        type="button"
                        onClick={() => setPreview(null)}
                        className="rounded-xl border border-[var(--border-subtle)] px-4 py-2 text-xs"
                      >
                        انصراف
                      </button>
                    </div>
                  </div>
                )}

                {restoreResult && (
                  <div className="space-y-2 rounded-2xl border border-emerald-500/40 bg-emerald-950/20 p-4 text-xs">
                    <div className="flex items-center gap-2 font-bold text-emerald-400">
                      <CheckCircle2 className="h-4 w-4" />
                      <span>بازیابی کامل با موفقیت انجام شد!</span>
                    </div>
                    <div className="flex flex-wrap gap-2 text-[11px]">
                      {Object.entries(restoreResult).map(([k, v]) => (
                        <span
                          key={k}
                          className="rounded-lg bg-[var(--bg-card)] px-2 py-1"
                        >
                          {TABLE_LABELS[k] ?? k}: {formatNumberFa(v)}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </AppShell>
  );
}
