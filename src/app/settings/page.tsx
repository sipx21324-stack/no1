"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Database, Download, Save, Settings, Trash2, Upload } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { useAuth } from "@/components/AuthProvider";
import { formatToman } from "@/lib/jalali";

interface GameTypeItem {
  id: number;
  code: string;
  nameFa: string;
  hourlyRate: number;
  extraPlayerRate: number;
  isActive: boolean;
}

interface CategoryItem {
  id: number;
  nameFa: string;
}

interface CashAccountItem {
  id: number;
  code: string;
  nameFa: string;
  currentBalance: number;
}

export default function SettingsPage() {
  const { can, refreshUser, setTheme, toast } = useAuth();

  const [settings, setSettings] = useState<Record<string, string>>({});
  const [gameTypes, setGameTypes] = useState<GameTypeItem[]>([]);
  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [cashAccounts, setCashAccounts] = useState<CashAccountItem[]>([]);
  const [newCategoryName, setNewCategoryName] = useState("");
  const [newCashAccountName, setNewCashAccountName] = useState("");
  const [saving, setSaving] = useState(false);

  const loadSettings = useCallback(async () => {
    const res = await fetch("/api/settings", { cache: "no-store" });
    if (res.ok) {
      const data = await res.json();
      setSettings(data.settings ?? {});
      setGameTypes(data.gameTypes ?? []);
      setCategories(data.categories ?? []);
      setCashAccounts(data.cashAccounts ?? []);
    }
  }, []);

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

  const setField = (key: string, value: string) => {
    setSettings((prev) => ({ ...prev, [key]: value }));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch("/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          settings,
          gameTypes,
          newCategoryName: newCategoryName.trim() || undefined,
          newCashAccountName: newCashAccountName.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) toast(data.error || "خطا در ذخیره تنظیمات", "error");
      else {
        toast(data.message, "success");
        setNewCategoryName("");
        setNewCashAccountName("");
        if (
          settings.theme_default === "dark-red" ||
          settings.theme_default === "dark-carbon" ||
          settings.theme_default === "light"
        ) {
          setTheme(settings.theme_default);
        }
        await loadSettings();
        await refreshUser();
      }
    } finally {
      setSaving(false);
    }
  };

  const handleRestoreUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    try {
      const text = await f.text();
      const json = JSON.parse(text);
      if (
        !window.confirm(
          "آیا مطمئن هستید که کل اطلاعات دیتابیس با فایل بک‌آپ انتخاب‌شده بازیابی شود؟"
        )
      ) {
        return;
      }
      const res = await fetch("/api/backup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(json),
      });
      const data = await res.json();
      if (!res.ok) toast(data.error || "خطا در بازیابی فایل پشتیبان", "error");
      else {
        toast(data.message, "success");
        await loadSettings();
        await refreshUser();
      }
    } catch {
      toast("فایل پشتیبان JSON معتبر نیست", "error");
    } finally {
      e.target.value = "";
    }
  };

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-red-600/15 text-red-500">
              <Settings className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-extrabold">تنظیمات مدیریتی، تعرفه‌ها و پشتیبان‌گیری</h1>
              <p className="text-xs text-[var(--text-secondary)]">
                تعرفه بازی‌ها، دسته‌بندی‌ها، صندوق‌ها، تنظیمات امن وب‌سرویس SMSRaygan و نسخه پشتیبان دیتابیس
              </p>
            </div>
          </div>
        </div>

        <form onSubmit={handleSave} className="space-y-5">
          {/* 1. Club Info & Currency & Thresholds */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5 space-y-3">
              <h2 className="text-sm font-extrabold text-red-400">
                اطلاعات مجموعه، فاکتور و واحد پول
              </h2>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                    نام مجموعه
                  </label>
                  <input
                    value={settings.club_name ?? ""}
                    onChange={(e) => setField("club_name", e.target.value)}
                    className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                    تلفن مجموعه
                  </label>
                  <input
                    dir="ltr"
                    value={settings.club_phone ?? ""}
                    onChange={(e) => setField("club_phone", e.target.value)}
                    className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-left text-xs"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                  آدرس مجموعه
                </label>
                <input
                  value={settings.club_address ?? ""}
                  onChange={(e) => setField("club_address", e.target.value)}
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-xs"
                />
              </div>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div>
                  <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">
                    واحد پول
                  </label>
                  <input
                    value={settings.currency_unit ?? "تومان"}
                    onChange={(e) => setField("currency_unit", e.target.value)}
                    className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-2.5 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">
                    پیشوند فاکتور
                  </label>
                  <input
                    dir="ltr"
                    value={settings.invoice_prefix ?? "INV"}
                    onChange={(e) => setField("invoice_prefix", e.target.value)}
                    className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-2.5 py-2 text-left text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">
                    هشدار موجودی
                  </label>
                  <input
                    type="number"
                    value={settings.default_min_stock_alert ?? "5"}
                    onChange={(e) => setField("default_min_stock_alert", e.target.value)}
                    className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-2.5 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">
                    تم پیش‌فرض
                  </label>
                  <select
                    value={settings.theme_default ?? "dark-red"}
                    onChange={(e) => setField("theme_default", e.target.value)}
                    className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-2 py-2 text-xs"
                  >
                    <option value="dark-red">دارک قرمز (No1)</option>
                    <option value="dark-carbon">کربن تیره</option>
                    <option value="light">روشن</option>
                  </select>
                </div>
              </div>
            </div>

            {/* 2. SMSRaygan Server-side Secret Settings */}
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5 space-y-3">
              <h2 className="text-sm font-extrabold text-red-400">
                تنظیمات اتصال امن به وب‌سرویس SMSRaygan.com
              </h2>
              <p className="text-[11px] text-[var(--text-secondary)]">
                اطلاعات احراز هویت منحصراً در دیتابیس سرور ذخیره شده و هرگز به کد مرورگر ارسال نمی‌شوند.
              </p>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                    آدرس پایه API رسمی
                  </label>
                  <input
                    dir="ltr"
                    value={settings.sms_base_url ?? "https://www.raygansms.com/api/smsAPI"}
                    onChange={(e) => setField("sms_base_url", e.target.value)}
                    className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-left text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                    شماره خط ارسال‌کننده
                  </label>
                  <input
                    dir="ltr"
                    value={settings.sms_sender_number ?? ""}
                    onChange={(e) => setField("sms_sender_number", e.target.value)}
                    placeholder="مثلاً 5000221030"
                    className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-left text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                    نام کاربری SMSRaygan
                  </label>
                  <input
                    dir="ltr"
                    value={settings.sms_username ?? ""}
                    onChange={(e) => setField("sms_username", e.target.value)}
                    className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-left text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                    رمز عبور / API Key وب‌سرویس
                  </label>
                  <input
                    type="password"
                    dir="ltr"
                    value={settings.sms_password ?? ""}
                    onChange={(e) => setField("sms_password", e.target.value)}
                    className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-left text-xs"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.sms_enabled === "true"}
                  onChange={(e) => setField("sms_enabled", e.target.checked ? "true" : "false")}
                  className="accent-red-600"
                />
                <span>فعال‌سازی ارسال پیامک واقعی از طریق SMSRaygan</span>
              </label>
            </div>
          </div>

          {/* 3. Game Types Pricing */}
          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5 space-y-3">
            <h2 className="text-sm font-extrabold text-red-400">
              مدیریت قیمت خدمات بازی (نرخ ساعتی به تومان)
            </h2>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {gameTypes.map((gt, idx) => (
                <div
                  key={gt.id}
                  className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] p-3 space-y-2 text-xs"
                >
                  <div className="flex items-center justify-between font-bold">
                    <span>{gt.nameFa}</span>
                    <input
                      type="checkbox"
                      checked={gt.isActive}
                      onChange={(e) =>
                        setGameTypes((prev) =>
                          prev.map((row, i) =>
                            i === idx ? { ...row, isActive: e.target.checked } : row
                          )
                        )
                      }
                      className="accent-red-600"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-[var(--text-secondary)]">
                      نرخ ساعتی (تومان)
                    </label>
                    <input
                      type="number"
                      value={gt.hourlyRate}
                      onChange={(e) =>
                        setGameTypes((prev) =>
                          prev.map((row, i) =>
                            i === idx
                              ? { ...row, hourlyRate: Number(e.target.value) || 0 }
                              : row
                          )
                        )
                      }
                      className="mt-0.5 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2 py-1.5 font-bold"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-[var(--text-secondary)]">
                      نرخ هر نفر اضافه (ساعتی)
                    </label>
                    <input
                      type="number"
                      value={gt.extraPlayerRate}
                      onChange={(e) =>
                        setGameTypes((prev) =>
                          prev.map((row, i) =>
                            i === idx
                              ? { ...row, extraPlayerRate: Number(e.target.value) || 0 }
                              : row
                          )
                        )
                      }
                      className="mt-0.5 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2 py-1.5"
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* 4. Categories & Cash Accounts */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5 space-y-3">
              <h2 className="text-sm font-extrabold">دسته‌بندی محصولات</h2>
              <div className="flex flex-wrap gap-1.5">
                {categories.map((c) => (
                  <span
                    key={c.id}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--bg-elevated)] px-2.5 py-1 text-xs"
                  >
                    <span>{c.nameFa}</span>
                    {can("products", "delete") && (
                      <button
                        type="button"
                        onClick={async () => {
                          const reason = window.prompt(`حذف دسته‌بندی «${c.nameFa}» و انتقال به بایگانی؟`, "حذف از تنظیمات");
                          if (reason === null) return;
                          const res = await fetch(`/api/categories/${c.id}`, {
                            method: "DELETE",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({ reason }),
                          });
                          const d = await res.json();
                          if (res.ok) {
                            toast(d.message, "success");
                            loadSettings();
                          } else {
                            toast(d.error || "خطا", "error");
                          }
                        }}
                        className="text-red-400 hover:text-red-300"
                        title="حذف دسته‌بندی"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    )}
                  </span>
                ))}
              </div>
              <input
                value={newCategoryName}
                onChange={(e) => setNewCategoryName(e.target.value)}
                placeholder="افزودن دسته‌بندی جدید (مثلاً پکیج گیمینگ)..."
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-xs"
              />
            </div>

            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5 space-y-3">
              <h2 className="text-sm font-extrabold">صندوق‌ها و حساب‌های بانکی</h2>
              <div className="space-y-1.5 text-xs">
                {cashAccounts.map((ca) => (
                  <div
                    key={ca.id}
                    className="flex justify-between rounded-lg bg-[var(--bg-primary)] px-3 py-1.5"
                  >
                    <span>{ca.nameFa}</span>
                    <span className="font-bold text-emerald-400">
                      {formatToman(ca.currentBalance, "تومان")}
                    </span>
                  </div>
                ))}
              </div>
              <input
                value={newCashAccountName}
                onChange={(e) => setNewCashAccountName(e.target.value)}
                placeholder="افزودن حساب بانکی جدید (مثلاً حساب بانک ملت)..."
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-xs"
              />
            </div>
          </div>

          {can("settings", "edit") && (
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={saving}
                className="flex items-center gap-2 rounded-xl bg-red-600 px-6 py-3 text-sm font-bold text-white shadow hover:bg-red-700 disabled:opacity-50"
              >
                <Save className="h-4 w-4" />
                {saving ? "در حال ذخیره..." : "ذخیره تمام تنظیمات سیستم"}
              </button>
            </div>
          )}
        </form>

        {/* 5. Database Backup & Restore */}
        {can("backup", "export") && (
          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5 space-y-3">
            <div className="flex items-center gap-2">
              <Database className="h-5 w-5 text-red-500" />
              <h2 className="text-sm font-extrabold">پشتیبان‌گیری و بازیابی دیتابیس</h2>
            </div>
            <p className="text-xs text-[var(--text-secondary)]">
              دریافت نسخه پشتیبان کامل از تمامی جداول مشتریان، بازی‌ها، فاکتورها، انبار و اسناد حسابداری به فرمت JSON استاندارد.
            </p>
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={async () => {
                  const res = await fetch("/api/backup");
                  if (!res.ok) {
                    toast("خطا در دریافت نسخه پشتیبان", "error");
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
                }}
                className="flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-emerald-700"
              >
                <Download className="h-4 w-4" />
                دانلود نسخه پشتیبان کامل (JSON)
              </button>

              <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-4 py-2.5 text-xs font-bold hover:border-red-500">
                <Upload className="h-4 w-4 text-red-400" />
                <span>بررسی و بازیابی فایل پشتیبان</span>
                <input
                  type="file"
                  accept="application/json"
                  onChange={handleRestoreUpload}
                  className="hidden"
                />
              </label>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
