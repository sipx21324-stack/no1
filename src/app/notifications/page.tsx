"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Bell, CheckCheck, RefreshCw } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { useAuth } from "@/components/AuthProvider";
import { formatJalaliDateTime, toPersianDigits } from "@/lib/jalali";

interface NotifRow {
  id: number;
  type: string;
  title: string;
  message: string;
  severity: string;
  isRead: boolean;
  createdAt: string;
}

export default function NotificationsPage() {
  const { refreshUser, toast } = useAuth();
  const [items, setItems] = useState<NotifRow[]>([]);
  const [loading, setLoading] = useState(true);

  const loadNotifs = useCallback(async (refresh = false) => {
    setLoading(true);
    try {
      const res = await fetch(`/api/notifications${refresh ? "?refresh=1" : ""}`, {
        cache: "no-store",
      });
      if (res.ok) {
        setItems((await res.json()).notifications ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadNotifs(true);
  }, [loadNotifs]);

  const markRead = async (id?: number) => {
    await fetch("/api/notifications", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(id ? { id } : { markAllRead: true }),
    });
    toast("وضعیت اعلان‌ها به‌روزرسانی شد", "success");
    await loadNotifs(false);
    await refreshUser();
  };

  return (
    <AppShell>
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-red-600/15 text-red-500">
              <Bell className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-extrabold">مرکز اعلان‌ها و هشدارهای سیستمی</h1>
              <p className="text-xs text-[var(--text-secondary)]">
                کمبود موجودی، تاریخ انقضا، بدهی‌های جدید، درخواست‌های ثبت‌نام، لغو فاکتور و مغایرت صندوق
              </p>
            </div>
          </div>

          <div className="flex gap-2">
            <button
              onClick={() => loadNotifs(true)}
              className="flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] px-3 py-2 text-xs font-bold"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              اسکن هشدارها
            </button>
            <button
              onClick={() => markRead()}
              className="flex items-center gap-1.5 rounded-xl bg-red-600 px-3.5 py-2 text-xs font-bold text-white"
            >
              <CheckCheck className="h-4 w-4" />
              علامت‌گذاری همه به عنوان خوانده‌شده
            </button>
          </div>
        </div>

        <div className="space-y-2.5">
          {items.length === 0 ? (
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-8 text-center text-xs text-[var(--text-secondary)]">
              هیچ اعلانی ثبت نشده است.
            </div>
          ) : (
            items.map((n) => (
              <div
                key={n.id}
                className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-4 transition ${
                  n.isRead
                    ? "border-[var(--border-subtle)] bg-[var(--bg-card)] opacity-70"
                    : n.severity === "critical"
                    ? "border-red-500/50 bg-red-950/20"
                    : n.severity === "warning"
                    ? "border-amber-500/40 bg-amber-950/15"
                    : "border-red-500/30 bg-[var(--bg-card)]"
                }`}
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-extrabold">{n.title}</span>
                    {!n.isRead && (
                      <span className="rounded bg-red-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                        جدید
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-[var(--text-secondary)]">
                    {toPersianDigits(n.message)}
                  </p>
                  <div className="text-[10px] text-zinc-500">
                    {formatJalaliDateTime(n.createdAt)}
                  </div>
                </div>
                {!n.isRead && (
                  <button
                    onClick={() => markRead(n.id)}
                    className="rounded-xl border border-[var(--border-subtle)] px-3 py-1.5 text-xs hover:border-red-500"
                  >
                    خوانده شد
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </AppShell>
  );
}
