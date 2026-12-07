"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { storeFetch, useStore } from "@/components/StoreProvider";

export default function StoreChargePage() {
  const { customer, loading, toast, refreshCustomer } = useStore();
  const router = useRouter();
  const [amount, setAmount] = useState(50000);
  const [reference, setReference] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);

  if (!loading && !customer) {
    return (
      <div className="rounded-3xl border border-zinc-800 bg-zinc-950 p-8 text-center">
        <p className="text-sm text-zinc-400">برای شارژ حساب وارد شوید.</p>
        <Link href="/store/login" className="mt-4 inline-flex rounded-xl bg-red-600 px-4 py-2 text-xs font-bold text-white">
          ورود
        </Link>
      </div>
    );
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await storeFetch("/api/store/account/charge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amount,
          paymentMethod: "card_to_card",
          reference,
          notes,
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast(body.error || "شارژ انجام نشد", "error");
        return;
      }
      await refreshCustomer();
      toast(
        `ثبت شد: بدهی ${Number(body.currentDebt).toLocaleString("fa-IR")} · اعتبار ${Number(body.creditBalance).toLocaleString("fa-IR")}`,
        "success"
      );
      router.push("/store/wallet");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-lg space-y-4">
      <div>
        <h1 className="text-xl font-black">شارژ حساب باشگاه</h1>
        <p className="mt-1 text-xs text-zinc-500">
          مبلغ مستقیم در ERP ثبت می‌شود؛ اگر بدهی داشته باشید اول تسویه می‌شود و مانده به‌عنوان اعتبار می‌ماند.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-2xl border border-red-500/20 bg-red-950/20 p-3">
          <div className="text-[11px] text-zinc-400">بدهی فعلی</div>
          <div className="mt-1 text-lg font-black text-red-300">
            {(customer?.currentDebt ?? 0).toLocaleString("fa-IR")}
          </div>
        </div>
        <div className="rounded-2xl border border-emerald-500/20 bg-emerald-950/20 p-3">
          <div className="text-[11px] text-zinc-400">اعتبار فعلی</div>
          <div className="mt-1 text-lg font-black text-emerald-300">
            {(customer?.creditBalance ?? 0).toLocaleString("fa-IR")}
          </div>
        </div>
      </div>

      <form onSubmit={submit} className="space-y-3 rounded-3xl border border-zinc-800 bg-zinc-950 p-5">
        <div className="flex flex-wrap gap-2">
          {[50000, 100000, 200000, 500000].map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => setAmount(v)}
              className={`rounded-xl px-3 py-2 text-xs font-bold ${
                amount === v ? "bg-red-600 text-white" : "bg-zinc-900 text-zinc-300"
              }`}
            >
              {v.toLocaleString("fa-IR")}
            </button>
          ))}
        </div>
        <label className="block space-y-1.5">
          <span className="text-[11px] text-zinc-500">مبلغ (تومان)</span>
          <input
            type="number"
            min={1000}
            step={1000}
            value={amount}
            onChange={(e) => setAmount(Number(e.target.value) || 0)}
            className="w-full rounded-xl border border-zinc-800 bg-black px-3 py-3 text-sm outline-none focus:border-red-500"
            required
          />
        </label>
        <label className="block space-y-1.5">
          <span className="text-[11px] text-zinc-500">کد پیگیری کارت‌به‌کارت</span>
          <input
            value={reference}
            onChange={(e) => setReference(e.target.value)}
            placeholder="مثلاً شماره پیگیری بانکی"
            className="w-full rounded-xl border border-zinc-800 bg-black px-3 py-3 text-sm outline-none focus:border-red-500"
            required
          />
        </label>
        <label className="block space-y-1.5">
          <span className="text-[11px] text-zinc-500">یادداشت (اختیاری)</span>
          <input
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="w-full rounded-xl border border-zinc-800 bg-black px-3 py-3 text-sm outline-none focus:border-red-500"
          />
        </label>
        <button
          disabled={busy}
          className="w-full rounded-xl bg-emerald-600 py-3 text-sm font-bold text-white disabled:opacity-60"
        >
          {busy ? "در حال ثبت در ERP..." : "ثبت شارژ و همگام‌سازی"}
        </button>
      </form>
    </div>
  );
}
