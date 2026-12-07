"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { storeFetch, useStore } from "@/components/StoreProvider";

type Product = {
  id: number;
  nameFa: string;
  price: number;
  staffPrice: number;
  unit: string;
  imageUrl: string | null;
  categoryName: string;
  stockQty: number;
  description: string | null;
};

type Summary = {
  ordersCount: number;
  ordersAmount: number;
  unpaidToday: number;
  paymentsCount: number;
  paymentsAmount: number;
  ledgerDebit: number;
  ledgerCredit: number;
  account: {
    currentDebt: number;
    creditBalance: number;
    statusLabel: string;
    netBalance: number;
  } | null;
};

export default function StoreHomePage() {
  const { customer, loading, addToCart, refreshCustomer } = useStore();
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [category, setCategory] = useState("همه");
  const [q, setQ] = useState("");
  const [fetching, setFetching] = useState(true);
  const [summary, setSummary] = useState<Summary | null>(null);

  useEffect(() => {
    fetch("/api/store/catalog", { cache: "no-store" })
      .then((r) => r.json())
      .then((body) => {
        setProducts(body.products ?? []);
        setCategories(["همه", ...(body.categories ?? [])]);
      })
      .finally(() => setFetching(false));
  }, []);

  useEffect(() => {
    if (!customer) {
      setSummary(null);
      return;
    }
    refreshCustomer();
    storeFetch("/api/store/account/summary", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((body) => body && setSummary(body));
    const timer = setInterval(() => {
      storeFetch("/api/store/account/summary", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((body) => body && setSummary(body));
      refreshCustomer();
    }, 15000);
    return () => clearInterval(timer);
  }, [customer, refreshCustomer]);

  const filtered = useMemo(() => {
    return products.filter((p) => {
      if (category !== "همه" && p.categoryName !== category) return false;
      if (q && !p.nameFa.includes(q)) return false;
      return true;
    });
  }, [products, category, q]);

  if (!loading && !customer) {
    return (
      <div className="rounded-3xl border border-zinc-800 bg-zinc-950 p-8 text-center">
        <h1 className="text-xl font-black">فروشگاه آنلاین NO1</h1>
        <p className="mt-2 text-sm text-zinc-400">
          برای دیدن موجودی، ولت و ثبت سفارش، وارد حساب باشگاه مشتریان شوید.
        </p>
        <Link
          href="/store/login"
          className="mt-5 inline-flex rounded-xl bg-red-600 px-5 py-3 text-sm font-bold text-white"
        >
          ورود به حساب
        </Link>
      </div>
    );
  }

  const debt = summary?.account?.currentDebt ?? customer?.currentDebt ?? 0;
  const credit = summary?.account?.creditBalance ?? customer?.creditBalance ?? 0;

  return (
    <div className="space-y-5">
      <section className="rounded-3xl border border-zinc-800 bg-gradient-to-l from-red-700/20 via-zinc-950 to-zinc-950 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-black">سلام {customer?.firstName}</h1>
            <p className="mt-2 text-sm text-zinc-400">
              خلاصه امروز و موجودی حسابتان مستقیم از ERP همگام می‌شود.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link href="/store/wallet" className="rounded-xl bg-zinc-900 px-3 py-2 text-xs font-bold">
              ولت
            </Link>
            <Link href="/store/charge" className="rounded-xl bg-emerald-600 px-3 py-2 text-xs font-bold text-white">
              شارژ
            </Link>
            <Link href="/store/profile" className="rounded-xl bg-zinc-900 px-3 py-2 text-xs font-bold">
              پروفایل
            </Link>
          </div>
        </div>

        <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-2xl border border-zinc-800 bg-black/30 p-3">
            <div className="text-[11px] text-zinc-500">سفارش امروز</div>
            <div className="mt-1 text-xl font-black">
              {(summary?.ordersCount ?? 0).toLocaleString("fa-IR")}
            </div>
            <div className="mt-1 text-[11px] text-zinc-500">
              {(summary?.ordersAmount ?? 0).toLocaleString("fa-IR")} تومان
            </div>
          </div>
          <div className="rounded-2xl border border-zinc-800 bg-black/30 p-3">
            <div className="text-[11px] text-zinc-500">پرداخت امروز</div>
            <div className="mt-1 text-xl font-black text-emerald-300">
              {(summary?.paymentsAmount ?? 0).toLocaleString("fa-IR")}
            </div>
            <div className="mt-1 text-[11px] text-zinc-500">
              {(summary?.paymentsCount ?? 0).toLocaleString("fa-IR")} تراکنش
            </div>
          </div>
          <div className="rounded-2xl border border-red-500/20 bg-red-950/20 p-3">
            <div className="text-[11px] text-red-300/80">بدهی ERP</div>
            <div className="mt-1 text-xl font-black text-red-300">
              {debt.toLocaleString("fa-IR")}
            </div>
          </div>
          <div className="rounded-2xl border border-emerald-500/20 bg-emerald-950/20 p-3">
            <div className="text-[11px] text-emerald-300/80">اعتبار ERP</div>
            <div className="mt-1 text-xl font-black text-emerald-300">
              {credit.toLocaleString("fa-IR")}
            </div>
            <div className="mt-1 text-[11px] text-zinc-500">
              وضعیت: {summary?.account?.statusLabel || (debt > 0 ? "بدهکار" : "تسویه")}
            </div>
          </div>
        </div>
      </section>

      <section className="rounded-3xl border border-zinc-800 bg-zinc-950 p-5">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 className="text-base font-bold">فروشگاه</h2>
            <p className="mt-1 text-xs text-zinc-500">موجودی از انبار گیم‌کلاب ERP</p>
          </div>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="جستجوی محصول..."
            className="min-w-[200px] flex-1 rounded-xl border border-zinc-800 bg-black px-3 py-2.5 text-sm outline-none focus:border-red-500"
          />
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          {categories.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setCategory(c)}
              className={`rounded-full px-3 py-1.5 text-xs font-bold ${
                category === c ? "bg-red-600 text-white" : "bg-zinc-900 text-zinc-300"
              }`}
            >
              {c}
            </button>
          ))}
        </div>

        {fetching ? (
          <p className="mt-4 text-sm text-zinc-500">در حال بارگذاری محصولات...</p>
        ) : filtered.length === 0 ? (
          <p className="mt-4 text-sm text-zinc-500">محصولی پیدا نشد.</p>
        ) : (
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {filtered.map((product) => {
              const price = customer?.isStaff ? product.staffPrice : product.price;
              const available = product.stockQty > 0;
              return (
                <article
                  key={product.id}
                  className="flex flex-col overflow-hidden rounded-3xl border border-zinc-800 bg-black/20"
                >
                  <div className="flex h-32 items-center justify-center bg-zinc-900 text-zinc-600">
                    {product.imageUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={product.imageUrl}
                        alt={product.nameFa}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <span className="text-xs">بدون تصویر</span>
                    )}
                  </div>
                  <div className="flex flex-1 flex-col p-4">
                    <div className="text-[11px] text-zinc-500">{product.categoryName}</div>
                    <h3 className="mt-1 text-base font-bold">{product.nameFa}</h3>
                    <div className="mt-2 flex items-center justify-between text-sm">
                      <span className="font-black text-red-400">
                        {price.toLocaleString("fa-IR")} ت
                      </span>
                      <span className={available ? "text-emerald-400" : "text-zinc-500"}>
                        {available
                          ? `موجود ${product.stockQty.toLocaleString("fa-IR")}`
                          : "ناموجود"}
                      </span>
                    </div>
                    <button
                      type="button"
                      disabled={!available}
                      onClick={() =>
                        addToCart({
                          productId: product.id,
                          nameFa: product.nameFa,
                          unitPrice: price,
                          stockQty: product.stockQty,
                          imageUrl: product.imageUrl,
                        })
                      }
                      className="mt-4 rounded-xl bg-red-600 py-2.5 text-xs font-bold text-white disabled:cursor-not-allowed disabled:bg-zinc-800 disabled:text-zinc-500"
                    >
                      افزودن به سبد
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
