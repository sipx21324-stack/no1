"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { storeFetch, useStore } from "@/components/StoreProvider";
import { formatJalaliDateTime } from "@/lib/jalali";

type Account = {
  customerCode: string;
  firstName: string;
  lastName: string;
  phone: string;
  membershipDate: string | null;
  visitCount: number;
  currentDebt: number;
  creditBalance: number;
  statusLabel: string;
  lastVisitAt: string | null;
};

export default function StoreProfilePage() {
  const { customer, loading, toast, refreshCustomer, logout } = useStore();
  const [account, setAccount] = useState<Account | null>(null);
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!customer) return;
    storeFetch("/api/store/account/profile", { cache: "no-store" })
      .then((r) => r.json())
      .then((body) => {
        if (body.account) {
          setAccount(body.account);
          setFirstName(body.account.firstName);
          setLastName(body.account.lastName);
        }
      });
  }, [customer]);

  if (!loading && !customer) {
    return (
      <div className="rounded-3xl border border-zinc-800 bg-zinc-950 p-8 text-center">
        <p className="text-sm text-zinc-400">برای تنظیمات حساب وارد شوید.</p>
        <Link href="/store/login" className="mt-4 inline-flex rounded-xl bg-red-600 px-4 py-2 text-xs font-bold text-white">
          ورود
        </Link>
      </div>
    );
  }

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await storeFetch("/api/store/account/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ firstName, lastName }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast(body.error || "ذخیره نشد", "error");
        return;
      }
      setAccount(body.account);
      await refreshCustomer();
      toast("پروفایل در ERP به‌روز شد", "success");
    } finally {
      setBusy(false);
    }
  };

  const savePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await storeFetch("/api/store/account/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "password",
          currentPassword,
          newPassword,
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast(body.error || "تغییر رمز انجام نشد", "error");
        return;
      }
      setCurrentPassword("");
      setNewPassword("");
      toast("رمز عبور تغییر کرد", "success");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-lg space-y-4">
      <div>
        <h1 className="text-xl font-black">پروفایل و تنظیمات</h1>
        <p className="mt-1 text-xs text-zinc-500">اطلاعات حساب باشگاه مشتریان ERP</p>
      </div>

      <div className="rounded-3xl border border-zinc-800 bg-zinc-950 p-4 text-xs text-zinc-400 space-y-1">
        <div>کد مشتری: <span className="text-zinc-100 font-bold">{account?.customerCode || customer?.customerCode}</span></div>
        <div>موبایل: <span className="text-zinc-100 font-bold">{account?.phone || customer?.phone}</span></div>
        <div>وضعیت: <span className="text-zinc-100 font-bold">{account?.statusLabel || "—"}</span></div>
        <div>تعداد مراجعه: {(account?.visitCount ?? 0).toLocaleString("fa-IR")}</div>
        <div>
          عضویت:{" "}
          {account?.membershipDate ? formatJalaliDateTime(account.membershipDate) : "—"}
        </div>
        <div>
          آخرین مراجعه:{" "}
          {account?.lastVisitAt ? formatJalaliDateTime(account.lastVisitAt) : "—"}
        </div>
      </div>

      <form onSubmit={saveProfile} className="space-y-3 rounded-3xl border border-zinc-800 bg-zinc-950 p-5">
        <h2 className="text-sm font-bold">ویرایش مشخصات</h2>
        <div className="grid grid-cols-2 gap-2">
          <input
            value={firstName}
            onChange={(e) => setFirstName(e.target.value)}
            placeholder="نام"
            className="rounded-xl border border-zinc-800 bg-black px-3 py-3 text-sm outline-none focus:border-red-500"
            required
          />
          <input
            value={lastName}
            onChange={(e) => setLastName(e.target.value)}
            placeholder="نام خانوادگی"
            className="rounded-xl border border-zinc-800 bg-black px-3 py-3 text-sm outline-none focus:border-red-500"
            required
          />
        </div>
        <button
          disabled={busy}
          className="w-full rounded-xl bg-red-600 py-3 text-sm font-bold text-white disabled:opacity-60"
        >
          ذخیره در ERP
        </button>
      </form>

      <form onSubmit={savePassword} className="space-y-3 rounded-3xl border border-zinc-800 bg-zinc-950 p-5">
        <h2 className="text-sm font-bold">تغییر رمز ورود</h2>
        <input
          type="password"
          value={currentPassword}
          onChange={(e) => setCurrentPassword(e.target.value)}
          placeholder="رمز فعلی"
          className="w-full rounded-xl border border-zinc-800 bg-black px-3 py-3 text-sm outline-none focus:border-red-500"
          required
        />
        <input
          type="password"
          value={newPassword}
          onChange={(e) => setNewPassword(e.target.value)}
          placeholder="رمز جدید (حداقل ۶ کاراکتر)"
          className="w-full rounded-xl border border-zinc-800 bg-black px-3 py-3 text-sm outline-none focus:border-red-500"
          required
        />
        <button
          disabled={busy}
          className="w-full rounded-xl bg-zinc-100 py-3 text-sm font-bold text-zinc-900 disabled:opacity-60"
        >
          تغییر رمز
        </button>
      </form>

      <button
        type="button"
        onClick={logout}
        className="w-full rounded-xl border border-zinc-700 py-3 text-sm font-bold text-zinc-400"
      >
        خروج از حساب
      </button>
    </div>
  );
}
