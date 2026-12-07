"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AppShell } from "@/components/AppShell";
import { useAuth } from "@/components/AuthProvider";

type Camera = {
  id: number;
  nameFa: string;
  host: string;
  port: number;
  streamUrl: string;
  snapshotUrl: string;
  testUrl: string;
  isActive: boolean;
  hostIsPrivate?: boolean;
  hasMjpegUrl?: boolean;
};

function CameraTile({ camera }: { camera: Camera }) {
  const [mode, setMode] = useState<"live" | "snapshot">("live");
  const [tick, setTick] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    if (mode !== "snapshot") return;
    const timer = setInterval(() => setTick((n) => n + 1), 4000);
    return () => clearInterval(timer);
  }, [mode]);

  const diagnose = async () => {
    setChecking(true);
    try {
      const res = await fetch(camera.testUrl || `/api/cameras/${camera.id}/test`, {
        method: "POST",
      });
      const body = await res.json().catch(() => ({}));
      if (body.ok) {
        setError(null);
        setTick((n) => n + 1);
      } else {
        setError(body.message || body.error || "اتصال برقرار نشد");
      }
    } catch {
      setError("تست اتصال انجام نشد");
    } finally {
      setChecking(false);
    }
  };

  useEffect(() => {
    if (camera.hostIsPrivate && !camera.hasMjpegUrl) {
      setError(
        `سرور به آی‌پی داخلی ${camera.host} دسترسی ندارد. از «تست اتصال» یا تنظیم رله LAN در پنل دوربین‌ها استفاده کنید.`
      );
    }
  }, [camera.host, camera.hostIsPrivate, camera.hasMjpegUrl]);

  return (
    <article className="overflow-hidden rounded-3xl border border-[var(--border-subtle)] bg-[var(--bg-card)]">
      <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-3 py-2">
        <div>
          <div className="text-sm font-bold text-[var(--text-primary)]">{camera.nameFa}</div>
          <div className="text-[10px] text-[var(--text-secondary)]">
            {camera.host}:{camera.port}
          </div>
        </div>
        <div className="flex gap-1">
          <button
            type="button"
            onClick={() => {
              setError(null);
              setMode("live");
              setTick((n) => n + 1);
            }}
            className={`rounded-lg px-2 py-1 text-[10px] font-bold ${
              mode === "live" ? "bg-red-600 text-white" : "bg-[var(--bg-elevated)]"
            }`}
          >
            Live
          </button>
          <button
            type="button"
            onClick={() => {
              setError(null);
              setMode("snapshot");
              setTick((n) => n + 1);
            }}
            className={`rounded-lg px-2 py-1 text-[10px] font-bold ${
              mode === "snapshot" ? "bg-red-600 text-white" : "bg-[var(--bg-elevated)]"
            }`}
          >
            Snapshot
          </button>
        </div>
      </div>
      <div className="relative aspect-video bg-black">
        {error ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-4 text-center text-xs text-zinc-300">
            <div className="max-w-md leading-6">{error}</div>
            <div className="flex flex-wrap justify-center gap-2">
              <button
                type="button"
                disabled={checking}
                onClick={diagnose}
                className="rounded-lg bg-amber-700 px-3 py-1.5 text-[11px] font-bold text-white disabled:opacity-60"
              >
                {checking ? "در حال تست..." : "تست اتصال"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setTick((n) => n + 1);
                }}
                className="rounded-lg bg-zinc-800 px-3 py-1.5 text-[11px] font-bold text-white"
              >
                تلاش دوباره
              </button>
              <Link
                href="/cameras"
                className="rounded-lg bg-zinc-800 px-3 py-1.5 text-[11px] font-bold text-white"
              >
                تنظیمات
              </Link>
            </div>
          </div>
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={`${camera.id}-${mode}-${tick}`}
            src={
              mode === "live"
                ? `${camera.streamUrl}?t=${tick}`
                : `${camera.snapshotUrl}?t=${tick}`
            }
            alt={camera.nameFa}
            className="h-full w-full object-contain"
            onError={async () => {
              try {
                const res = await fetch(camera.testUrl || `/api/cameras/${camera.id}/test`, {
                  method: "POST",
                });
                const body = await res.json().catch(() => ({}));
                setError(body.message || "اتصال به استریم برقرار نشد");
              } catch {
                setError("اتصال به استریم برقرار نشد");
              }
            }}
          />
        )}
        {!error && (
          <div className="absolute left-2 top-2 rounded-full bg-black/60 px-2 py-1 text-[10px] font-bold text-red-400">
            ● LIVE RTSP
          </div>
        )}
      </div>
    </article>
  );
}

export default function CamerasDashboardPage() {
  const { toast } = useAuth();
  const [cameras, setCameras] = useState<Camera[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/cameras?active=1", { cache: "no-store" });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast(body.error || "خواندن دوربین‌ها انجام نشد", "error");
        return;
      }
      setCameras(body.cameras ?? []);
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    load();
    const timer = setInterval(load, 30000);
    return () => clearInterval(timer);
  }, [load]);

  return (
    <AppShell>
      <div className="space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4">
          <div>
            <div className="text-[11px] text-[var(--text-secondary)]">داشبورد ۳</div>
            <h1 className="text-xl font-extrabold text-[var(--text-primary)]">
              مانیتورینگ دوربین‌های مدار بسته
            </h1>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              استریم RTSP از طریق سرور به مرورگر تبدیل و نمایش داده می‌شود.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link
              href="/cameras"
              className="rounded-xl bg-[var(--bg-elevated)] px-3 py-2 text-xs font-bold"
            >
              تنظیمات دوربین‌ها
            </Link>
            <Link href="/dashboard" className="rounded-xl bg-[var(--bg-elevated)] px-3 py-2 text-xs text-red-400">
              داشبورد ۱
            </Link>
            <Link
              href="/dashboard/games"
              className="rounded-xl bg-[var(--bg-elevated)] px-3 py-2 text-xs text-red-400"
            >
              داشبورد ۲
            </Link>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4">
            <div className="text-xs text-[var(--text-secondary)]">دوربین فعال</div>
            <div className="mt-2 text-3xl font-extrabold text-[var(--text-primary)]">
              {cameras.length.toLocaleString("fa-IR")}
            </div>
          </div>
        </div>

        {loading ? (
          <p className="text-sm text-[var(--text-secondary)]">در حال بارگذاری...</p>
        ) : cameras.length === 0 ? (
          <div className="rounded-3xl border border-dashed border-[var(--border-subtle)] p-10 text-center">
            <p className="text-sm text-[var(--text-secondary)]">
              هنوز دوربین فعالی ثبت نشده است.
            </p>
            <Link
              href="/cameras"
              className="mt-4 inline-flex rounded-xl bg-red-600 px-4 py-2 text-xs font-bold text-white"
            >
              افزودن دوربین در پنل ادمین
            </Link>
          </div>
        ) : (
          <div className="grid gap-4 xl:grid-cols-2">
            {cameras.map((camera) => (
              <CameraTile key={camera.id} camera={camera} />
            ))}
          </div>
        )}
      </div>
    </AppShell>
  );
}
