"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useStore } from "@/components/StoreProvider";

export default function StoreLoginPage() {
  const { login, customer, loading } = useStore();
  const router = useRouter();
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!loading && customer) router.replace("/store");
  }, [loading, customer, router]);

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const ok = await login(phone, password);
      if (ok) router.replace("/store");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-md">
      <div className="overflow-hidden rounded-3xl border border-zinc-800 bg-zinc-950">
        <div className="bg-gradient-to-l from-red-700/30 via-transparent to-transparent p-6">
          <h1 className="text-2xl font-black">ورود به حساب باشگاه</h1>
          <p className="mt-2 text-sm text-zinc-400">
            با شماره موبایل باشگاه مشتریان وارد شوید و سفارش ثبت کنید.
          </p>
        </div>
        <form onSubmit={onSubmit} className="space-y-3 p-6">
          <label className="block space-y-1.5">
            <span className="text-[11px] text-zinc-500">شماره موبایل</span>
            <input
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="09xxxxxxxxx"
              inputMode="numeric"
              className="w-full rounded-xl border border-zinc-800 bg-black px-3 py-3 text-sm outline-none focus:border-red-500"
              required
            />
          </label>
          <label className="block space-y-1.5">
            <span className="text-[11px] text-zinc-500">رمز عبور</span>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="رمز حساب بازی یا ۶ رقم آخر موبایل"
              className="w-full rounded-xl border border-zinc-800 bg-black px-3 py-3 text-sm outline-none focus:border-red-500"
              required
            />
          </label>
          <p className="text-[11px] leading-relaxed text-zinc-500">
            اگر اولین ورود شماست و حساب بازی ندارید، رمز اولیه ۶ رقم آخر شماره موبایل است.
          </p>
          <button
            disabled={busy}
            className="w-full rounded-xl bg-red-600 py-3 text-sm font-bold text-white disabled:opacity-60"
          >
            {busy ? "در حال ورود..." : "ورود به فروشگاه"}
          </button>
        </form>
      </div>
    </div>
  );
}
