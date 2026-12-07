"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { storeFetch, useStore } from "@/components/StoreProvider";

export default function StoreCartPage() {
  const { customer, loading, cart, cartTotal, setQty, clearCart, toast, refreshCustomer } =
    useStore();
  const [busy, setBusy] = useState(false);
  const [notes, setNotes] = useState("");
  const router = useRouter();

  if (!loading && !customer) {
    return (
      <div className="rounded-3xl border border-zinc-800 bg-zinc-950 p-8 text-center">
        <p className="text-sm text-zinc-400">برای ثبت سفارش وارد شوید.</p>
        <Link href="/store/login" className="mt-4 inline-flex rounded-xl bg-red-600 px-4 py-2 text-xs font-bold text-white">
          ورود
        </Link>
      </div>
    );
  }

  const submit = async () => {
    if (!cart.length) return;
    setBusy(true);
    try {
      const res = await storeFetch("/api/store/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          notes,
          items: cart.map((c) => ({ productId: c.productId, quantity: c.quantity })),
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast(body.error || "ثبت سفارش انجام نشد", "error");
        return;
      }
      clearCart();
      await refreshCustomer();
      toast(`سفارش ${body.order.invoiceNumber} ثبت شد`, "success");
      router.push("/store/orders");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-black">سبد خرید</h1>
      {cart.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-zinc-800 p-8 text-center text-sm text-zinc-500">
          سبد خالی است.{" "}
          <Link href="/store" className="text-red-400">
            برو به فروشگاه
          </Link>
        </div>
      ) : (
        <>
          <div className="space-y-3">
            {cart.map((item) => (
              <div
                key={item.productId}
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-zinc-800 bg-zinc-950 p-4"
              >
                <div>
                  <div className="font-bold">{item.nameFa}</div>
                  <div className="mt-1 text-xs text-zinc-500">
                    {item.unitPrice.toLocaleString("fa-IR")} تومان · موجودی{" "}
                    {item.stockQty.toLocaleString("fa-IR")}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setQty(item.productId, item.quantity - 1)}
                    className="h-9 w-9 rounded-xl bg-zinc-900 font-bold"
                  >
                    −
                  </button>
                  <span className="w-8 text-center font-bold">
                    {item.quantity.toLocaleString("fa-IR")}
                  </span>
                  <button
                    type="button"
                    onClick={() => setQty(item.productId, item.quantity + 1)}
                    className="h-9 w-9 rounded-xl bg-zinc-900 font-bold"
                  >
                    +
                  </button>
                  <div className="mr-2 min-w-[90px] text-left text-sm font-black text-red-400">
                    {(item.quantity * item.unitPrice).toLocaleString("fa-IR")} ت
                  </div>
                </div>
              </div>
            ))}
          </div>

          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="یادداشت سفارش (اختیاری)"
            className="min-h-24 w-full rounded-2xl border border-zinc-800 bg-zinc-950 px-3 py-3 text-sm outline-none focus:border-red-500"
          />

          <div className="rounded-3xl border border-zinc-800 bg-zinc-950 p-4">
            <div className="flex items-center justify-between text-sm">
              <span className="text-zinc-400">جمع سفارش</span>
              <span className="text-xl font-black text-red-400">
                {cartTotal.toLocaleString("fa-IR")} تومان
              </span>
            </div>
            <p className="mt-2 text-[11px] leading-relaxed text-zinc-500">
              با ثبت سفارش، مبلغ روی حساب باشگاه شما منظور می‌شود و موجودی انبار ERP کم می‌گردد.
              پرداخت را می‌توانید در باشگاه تسویه کنید.
            </p>
            <button
              type="button"
              disabled={busy}
              onClick={submit}
              className="mt-4 w-full rounded-xl bg-red-600 py-3 text-sm font-bold text-white disabled:opacity-60"
            >
              {busy ? "در حال ثبت..." : "ثبت سفارش روی حساب باشگاه"}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
