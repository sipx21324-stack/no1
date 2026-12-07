"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { storeFetch, useStore } from "@/components/StoreProvider";
import { formatJalaliDateTime } from "@/lib/jalali";

type Account = {
  currentDebt: number;
  creditBalance: number;
  netBalance: number;
  statusLabel: string;
  totalPayments: number;
  totalStoreCharges: number;
  totalGameCharges: number;
};

type LedgerRow = {
  id: number;
  txType: string;
  direction: "debit" | "credit";
  amount: number;
  balanceAfter: number;
  description: string;
  txDate: string;
  paymentMethod: string | null;
};

const TX_FA: Record<string, string> = {
  invoice_charge: "خرید فروشگاه",
  game_charge: "هزینه بازی",
  payment: "پرداخت",
  debt_settlement: "تسویه بدهی",
  credit_deposit: "شارژ اعتبار",
  refund: "برگشت",
  discount: "تخفیف",
  reversal: "برگشت سند",
};

export default function StoreWalletPage() {
  const { customer, loading, refreshCustomer } = useStore();
  const [account, setAccount] = useState<Account | null>(null);
  const [ledger, setLedger] = useState<LedgerRow[]>([]);
  const [fetching, setFetching] = useState(true);

  const load = useCallback(async () => {
    if (!customer) {
      setFetching(false);
      return;
    }
    setFetching(true);
    try {
      const res = await storeFetch("/api/store/account/wallet", {
        cache: "no-store",
      });
      if (res.ok) {
        const body = await res.json();
        setAccount(body.account);
        setLedger(body.ledger ?? []);
      }
      await refreshCustomer();
    } finally {
      setFetching(false);
    }
  }, [customer, refreshCustomer]);

  useEffect(() => {
    load();
  }, [load]);

  if (!loading && !customer) {
    return (
      <div className="rounded-3xl border border-zinc-800 bg-zinc-950 p-8 text-center">
        <p className="text-sm text-zinc-400">برای مشاهده ولت وارد شوید.</p>
        <Link href="/store/login" className="mt-4 inline-flex rounded-xl bg-red-600 px-4 py-2 text-xs font-bold text-white">
          ورود
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-black">ولت حساب باشگاه</h1>
          <p className="mt-1 text-xs text-zinc-500">همگام با بدهی و اعتبار ERP</p>
        </div>
        <Link href="/store/charge" className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white">
          شارژ حساب
        </Link>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-3xl border border-red-500/30 bg-red-950/20 p-4">
          <div className="text-[11px] text-red-300/80">بدهی فعلی ERP</div>
          <div className="mt-2 text-2xl font-black text-red-300">
            {(account?.currentDebt ?? customer?.currentDebt ?? 0).toLocaleString("fa-IR")}
          </div>
        </div>
        <div className="rounded-3xl border border-emerald-500/30 bg-emerald-950/20 p-4">
          <div className="text-[11px] text-emerald-300/80">اعتبار / بستانکاری</div>
          <div className="mt-2 text-2xl font-black text-emerald-300">
            {(account?.creditBalance ?? customer?.creditBalance ?? 0).toLocaleString("fa-IR")}
          </div>
        </div>
        <div className="rounded-3xl border border-zinc-700 bg-zinc-950 p-4">
          <div className="text-[11px] text-zinc-500">وضعیت حساب</div>
          <div className="mt-2 text-2xl font-black">
            {account?.statusLabel || (customer?.currentDebt ? "بدهکار" : "تسویه")}
          </div>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-3 text-xs">
        <div className="rounded-2xl bg-zinc-950 border border-zinc-800 px-3 py-3">
          جمع خرید فروشگاه: {(account?.totalStoreCharges ?? 0).toLocaleString("fa-IR")} ت
        </div>
        <div className="rounded-2xl bg-zinc-950 border border-zinc-800 px-3 py-3">
          جمع هزینه بازی: {(account?.totalGameCharges ?? 0).toLocaleString("fa-IR")} ت
        </div>
        <div className="rounded-2xl bg-zinc-950 border border-zinc-800 px-3 py-3">
          جمع پرداخت‌ها: {(account?.totalPayments ?? 0).toLocaleString("fa-IR")} ت
        </div>
      </div>

      <section className="rounded-3xl border border-zinc-800 bg-zinc-950 p-4">
        <h2 className="text-sm font-bold">لاگ ولت</h2>
        {fetching ? (
          <p className="mt-3 text-xs text-zinc-500">در حال همگام‌سازی با ERP...</p>
        ) : ledger.length === 0 ? (
          <p className="mt-3 text-xs text-zinc-500">هنوز تراکنشی ثبت نشده است.</p>
        ) : (
          <div className="mt-3 space-y-2">
            {ledger.map((row) => (
              <div
                key={row.id}
                className="flex flex-wrap items-start justify-between gap-2 rounded-2xl border border-zinc-800/80 bg-black/30 px-3 py-3"
              >
                <div>
                  <div className="text-sm font-bold">
                    {TX_FA[row.txType] || row.txType}
                  </div>
                  <div className="mt-1 text-[11px] text-zinc-500">{row.description}</div>
                  <div className="mt-1 text-[10px] text-zinc-600">
                    {formatJalaliDateTime(row.txDate)}
                  </div>
                </div>
                <div className="text-left">
                  <div
                    className={`text-sm font-black ${
                      row.direction === "debit" ? "text-red-400" : "text-emerald-400"
                    }`}
                  >
                    {row.direction === "debit" ? "−" : "+"}
                    {row.amount.toLocaleString("fa-IR")}
                  </div>
                  <div className="mt-1 text-[10px] text-zinc-500">
                    مانده خالص: {row.balanceAfter.toLocaleString("fa-IR")}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
