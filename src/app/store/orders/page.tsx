"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { storeFetch, useStore } from "@/components/StoreProvider";
import { formatJalaliDateTime } from "@/lib/jalali";

type Order = {
  id: number;
  invoiceNumber: string;
  finalAmount: number;
  paidAmount: number;
  remainingDebt: number;
  status: string;
  notes: string | null;
  invoiceDate: string;
  items: Array<{
    productName: string;
    quantity: number;
    unitPrice: number;
    lineTotal: number;
  }>;
};

const STATUS_FA: Record<string, string> = {
  unpaid: "پرداخت‌نشده",
  partial: "نیمه‌پرداخت",
  settled: "تسویه‌شده",
  cancelled: "لغو شده",
};

export default function StoreOrdersPage() {
  const { customer, loading } = useStore();
  const [orders, setOrders] = useState<Order[]>([]);
  const [fetching, setFetching] = useState(true);

  useEffect(() => {
    if (!customer) {
      setFetching(false);
      return;
    }
    storeFetch("/api/store/orders", { cache: "no-store" })
      .then((r) => r.json())
      .then((body) => setOrders(body.orders ?? []))
      .finally(() => setFetching(false));
  }, [customer]);

  if (!loading && !customer) {
    return (
      <div className="rounded-3xl border border-zinc-800 bg-zinc-950 p-8 text-center">
        <p className="text-sm text-zinc-400">برای دیدن سفارش‌ها وارد شوید.</p>
        <Link href="/store/login" className="mt-4 inline-flex rounded-xl bg-red-600 px-4 py-2 text-xs font-bold text-white">
          ورود
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-black">سفارش‌های من</h1>
      {fetching ? (
        <p className="text-sm text-zinc-500">در حال خواندن...</p>
      ) : orders.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-zinc-800 p-8 text-center text-sm text-zinc-500">
          هنوز سفارشی ندارید.
        </div>
      ) : (
        <div className="space-y-3">
          {orders.map((order) => (
            <article
              key={order.id}
              className="rounded-3xl border border-zinc-800 bg-zinc-950 p-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="font-black">{order.invoiceNumber}</div>
                  <div className="mt-1 text-[11px] text-zinc-500">
                    {formatJalaliDateTime(order.invoiceDate)}
                  </div>
                </div>
                <div className="text-left">
                  <div className="text-sm font-black text-red-400">
                    {order.finalAmount.toLocaleString("fa-IR")} تومان
                  </div>
                  <div className="mt-1 text-[11px] text-zinc-400">
                    {STATUS_FA[order.status] || order.status}
                  </div>
                </div>
              </div>
              <ul className="mt-3 space-y-1 border-t border-zinc-800 pt-3 text-xs text-zinc-300">
                {order.items.map((item, idx) => (
                  <li key={`${order.id}-${idx}`} className="flex justify-between gap-2">
                    <span>
                      {item.productName} × {item.quantity.toLocaleString("fa-IR")}
                    </span>
                    <span>{item.lineTotal.toLocaleString("fa-IR")} ت</span>
                  </li>
                ))}
              </ul>
              {order.remainingDebt > 0 && (
                <p className="mt-3 text-[11px] text-amber-300">
                  مانده قابل تسویه در باشگاه:{" "}
                  {order.remainingDebt.toLocaleString("fa-IR")} تومان
                </p>
              )}
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
