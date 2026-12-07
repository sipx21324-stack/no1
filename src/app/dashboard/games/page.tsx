"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AppShell } from "@/components/AppShell";
import { useAuth } from "@/components/AuthProvider";
import { formatJalaliDateTime } from "@/lib/jalali";

type FloorState = "open" | "locked" | "paused" | "offline";
type OpenMode = "guest" | "customer";

interface FloorStation {
  id: number;
  code: string;
  nameFa: string;
  stationType: string;
  floorState: FloorState;
  ratePerMinute: number;
  ratePerHour: number;
  minPlayMinutes: number;
  lastHeartbeatAt: string | null;
  lastHostname: string | null;
  displayName: string | null;
  accountUsername: string | null;
  creditBalance: number | null;
  chargedAmount: number;
  startedAt: string | null;
  plannedEndAt: string | null;
  remainingMinutes: number | null;
  openedByStaff: boolean;
}

interface FloorData {
  counts: { open: number; locked: number; paused: number; offline: number; total: number };
  stations: FloorStation[];
  serverTime: string;
}

interface ClubCustomer {
  id: number;
  customerCode: string;
  firstName: string;
  lastName: string;
  phone: string;
  fullName: string;
  accountId: number | null;
  username: string | null;
  creditBalance: number;
}

interface ReportSession {
  id: number;
  status: string;
  stationCode: string;
  stationName: string;
  stationType: string;
  playerKind: "guest" | "customer" | "user";
  playerLabel: string;
  username: string;
  customerCode: string | null;
  phone: string | null;
  startedAt: string;
  endedAt: string | null;
  plannedMinutes: number | null;
  elapsedMinutes: number;
  ratePerMinute: number;
  chargedAmount: number;
  endReason: string | null;
}

interface ReportData {
  summary: {
    todaySessions: number;
    todayMinutes: number;
    todayAmount: number;
    activeSessions: number;
  };
  sessions: ReportSession[];
}

const STATE_FA: Record<FloorState, string> = {
  open: "باز",
  locked: "بسته",
  paused: "Pause",
  offline: "آفلاین",
};

const STATE_TONE: Record<FloorState, string> = {
  open: "border-emerald-500/50 bg-emerald-950/30 text-emerald-300",
  locked: "border-red-500/40 bg-red-950/25 text-red-300",
  paused: "border-amber-500/50 bg-amber-950/30 text-amber-200",
  offline: "border-zinc-500/40 bg-zinc-900/50 text-zinc-400",
};

const TYPE_FA: Record<string, string> = {
  pc: "PC",
  ps5: "PS5",
  vr: "VR",
};

const KIND_FA: Record<string, string> = {
  guest: "مهمان",
  customer: "باشگاه مشتریان",
  user: "کاربر",
};

function toFaDigits(value: string) {
  return value.replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[Number(d)]!);
}

function formatHms(totalSeconds: number) {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  return toFaDigits(
    [h, m, s].map((n) => String(n).padStart(2, "0")).join(":")
  );
}

function LiveElapsed({ startedAt, running }: { startedAt: string | null; running: boolean }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!running || !startedAt) return;
    const tick = () => setNow(Date.now());
    tick();
    const timer = setInterval(tick, 250);
    return () => clearInterval(timer);
  }, [running, startedAt]);
  if (!startedAt) return <span>—</span>;
  const elapsed = (now - new Date(startedAt).getTime()) / 1000;
  return (
    <div className="mt-3 rounded-2xl border border-current/20 bg-black/20 px-3 py-3 text-center">
      <div className="text-[11px] opacity-80">زمان بازی</div>
      <div className="mt-1 font-mono text-3xl font-black tracking-widest tabular-nums">
        {formatHms(elapsed)}
      </div>
      <div className="mt-1 text-[10px] opacity-70">ساعت : دقیقه : ثانیه</div>
    </div>
  );
}

export default function GamesFloorDashboard() {
  const { toast } = useAuth();
  const [data, setData] = useState<FloorData | null>(null);
  const [report, setReport] = useState<ReportData | null>(null);
  const [customers, setCustomers] = useState<ClubCustomer[]>([]);
  const [customerQ, setCustomerQ] = useState("");
  const [loading, setLoading] = useState(true);
  const [openFor, setOpenFor] = useState<FloorStation | null>(null);
  const [mode, setMode] = useState<OpenMode>("guest");
  const [guestName, setGuestName] = useState("مهمان");
  const [customerId, setCustomerId] = useState<number | "">("");
  const [minutes, setMinutes] = useState(30);
  const [busy, setBusy] = useState(false);
  const [showCreateCustomer, setShowCreateCustomer] = useState(false);
  const [newCustomer, setNewCustomer] = useState({
    firstName: "",
    lastName: "",
    phone: "",
    openingCredit: 0,
  });

  const loadReport = useCallback(async () => {
    const res = await fetch("/api/gamenet/sessions/report?limit=80", { cache: "no-store" });
    if (res.ok) setReport(await res.json());
  }, []);

  const loadCustomers = useCallback(async (q = "") => {
    const res = await fetch(
      `/api/gamenet/club-customers?q=${encodeURIComponent(q)}`,
      { cache: "no-store" }
    );
    if (res.ok) {
      const body = await res.json();
      setCustomers(body.customers ?? []);
    }
  }, []);

  const load = useCallback(async () => {
    try {
      const floorRes = await fetch("/api/dashboard/floor", { cache: "no-store" });
      if (floorRes.ok) setData(await floorRes.json());
      await Promise.all([loadReport(), loadCustomers(customerQ)]);
    } finally {
      setLoading(false);
    }
  }, [loadReport, loadCustomers, customerQ]);

  useEffect(() => {
    load();
    const timer = setInterval(() => {
      fetch("/api/dashboard/floor", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((body) => body && setData(body));
      loadReport();
    }, 5000);
    return () => clearInterval(timer);
  }, [load, loadReport]);

  useEffect(() => {
    const t = setTimeout(() => loadCustomers(customerQ), 250);
    return () => clearTimeout(t);
  }, [customerQ, loadCustomers]);

  const togglePause = async (station: FloorStation) => {
    const paused = station.floorState !== "paused";
    const res = await fetch(`/api/gamenet/stations/${station.code}/pause`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ paused }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) toast(body.error || "تغییر Pause انجام نشد", "error");
    else {
      toast(paused ? `${station.code} روی Pause رفت` : `${station.code} از Pause خارج شد`, "success");
      load();
    }
  };

  const closeStation = async (station: FloorStation) => {
    if (!window.confirm(`بستن ${station.nameFa}؟`)) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/gamenet/stations/${station.code}/session`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "close" }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) toast(body.error || "بستن انجام نشد", "error");
      else {
        toast(`${station.code} بسته شد`, "success");
        load();
      }
    } finally {
      setBusy(false);
    }
  };

  const openStation = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!openFor) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/gamenet/stations/${openFor.code}/session`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "open",
          mode,
          minutes,
          guestName: mode === "guest" ? guestName : undefined,
          customerId: mode === "customer" ? customerId : undefined,
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) toast(body.error || "باز کردن انجام نشد", "error");
      else {
        toast(
          `${openFor.code} برای ${body.displayName || "بازیکن"} به مدت ${minutes} دقیقه باز شد`,
          "success"
        );
        setOpenFor(null);
        setCustomerId("");
        load();
      }
    } finally {
      setBusy(false);
    }
  };

  const createCustomer = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    try {
      const res = await fetch("/api/gamenet/club-customers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(newCustomer),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast(body.error || "ثبت مشتری انجام نشد", "error");
        return;
      }
      toast(
        `مشتری «${body.customer.firstName} ${body.customer.lastName}» ثبت شد`,
        "success"
      );
      setShowCreateCustomer(false);
      setNewCustomer({ firstName: "", lastName: "", phone: "", openingCredit: 0 });
      await loadCustomers(customerQ);
      if (openFor) {
        setMode("customer");
        setCustomerId(body.customer.id);
      }
    } finally {
      setBusy(false);
    }
  };

  const groups = ["pc", "ps5", "vr"].map((type) => ({
    type,
    stations: (data?.stations ?? []).filter((s) => s.stationType === type),
  }));

  const costPreview = openFor ? openFor.ratePerMinute * minutes : 0;
  const selectedCustomer = customers.find((c) => c.id === customerId);
  const minPlay = openFor?.minPlayMinutes ?? 1;

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4">
          <div>
            <div className="text-[11px] text-[var(--text-secondary)]">داشبورد ۲</div>
            <h1 className="text-xl font-extrabold text-[var(--text-primary)]">
              نمای زنده بازی‌ها
            </h1>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              باز/بسته/Pause سیستم‌ها، مهمان یا باشگاه مشتریان، و گزارش مدیریتی حساب‌ها.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setShowCreateCustomer(true)}
              className="rounded-xl bg-sky-700 px-3 py-2 text-xs font-bold text-white"
            >
              مشتری جدید
            </button>
            <Link href="/dashboard" className="rounded-xl bg-[var(--bg-elevated)] px-3 py-2 text-xs text-red-400">
              داشبورد مدیریت ۱
            </Link>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[
            ["باز", data?.counts.open ?? 0, "text-emerald-400"],
            ["بسته", data?.counts.locked ?? 0, "text-red-400"],
            ["Pause", data?.counts.paused ?? 0, "text-amber-300"],
            ["آفلاین", data?.counts.offline ?? 0, "text-zinc-400"],
          ].map(([label, value, tone]) => (
            <div
              key={String(label)}
              className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4"
            >
              <div className="text-xs text-[var(--text-secondary)]">{label}</div>
              <div className={`mt-2 text-3xl font-extrabold ${tone}`}>{value}</div>
            </div>
          ))}
        </div>

        <section className="space-y-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-[var(--text-primary)]">گزارش مدیریتی حساب‌ها</h2>
              <p className="mt-1 text-[11px] text-[var(--text-secondary)]">
                چه سیستمی باز شده، چند دقیقه، چقدر شده
              </p>
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {[
              ["سشن امروز", report?.summary.todaySessions ?? 0],
              ["دقیقه امروز", report?.summary.todayMinutes ?? 0],
              ["مبلغ امروز", report?.summary.todayAmount ?? 0],
              ["سشن فعال", report?.summary.activeSessions ?? 0],
            ].map(([label, value]) => (
              <div key={String(label)} className="rounded-xl bg-[var(--bg-elevated)] px-3 py-3">
                <div className="text-[11px] text-[var(--text-secondary)]">{label}</div>
                <div className="mt-1 text-xl font-extrabold text-[var(--text-primary)]">
                  {Number(value).toLocaleString("fa-IR")}
                  {label === "مبلغ امروز" ? " ت" : ""}
                </div>
              </div>
            ))}
          </div>
          <div className="overflow-x-auto">
            <table className="min-w-full text-right text-xs">
              <thead className="text-[var(--text-secondary)]">
                <tr className="border-b border-[var(--border-subtle)]">
                  <th className="px-2 py-2 font-medium">سیستم</th>
                  <th className="px-2 py-2 font-medium">بازیکن</th>
                  <th className="px-2 py-2 font-medium">نوع</th>
                  <th className="px-2 py-2 font-medium">دقیقه</th>
                  <th className="px-2 py-2 font-medium">مبلغ</th>
                  <th className="px-2 py-2 font-medium">وضعیت</th>
                  <th className="px-2 py-2 font-medium">شروع</th>
                  <th className="px-2 py-2 font-medium">پایان</th>
                </tr>
              </thead>
              <tbody>
                {(report?.sessions ?? []).map((row) => (
                  <tr key={row.id} className="border-b border-[var(--border-subtle)]/60">
                    <td className="px-2 py-2 text-[var(--text-primary)]">
                      <div className="font-bold">{row.stationName}</div>
                      <div className="text-[10px] opacity-70">
                        {row.stationCode} · {TYPE_FA[row.stationType] || row.stationType}
                      </div>
                    </td>
                    <td className="px-2 py-2 text-[var(--text-primary)]">
                      <div>{row.playerLabel}</div>
                      {row.phone && (
                        <div className="text-[10px] opacity-70">{row.phone}</div>
                      )}
                    </td>
                    <td className="px-2 py-2">{KIND_FA[row.playerKind] || row.playerKind}</td>
                    <td className="px-2 py-2">
                      {row.elapsedMinutes.toLocaleString("fa-IR")}
                      {row.plannedMinutes != null && (
                        <span className="opacity-60">
                          {" "}/ {row.plannedMinutes.toLocaleString("fa-IR")}
                        </span>
                      )}
                    </td>
                    <td className="px-2 py-2">
                      {row.chargedAmount.toLocaleString("fa-IR")} ت
                    </td>
                    <td className="px-2 py-2">
                      {row.status === "active"
                        ? "فعال"
                        : row.status === "paused"
                          ? "Pause"
                          : "بسته"}
                    </td>
                    <td className="px-2 py-2 whitespace-nowrap">
                      {formatJalaliDateTime(row.startedAt)}
                    </td>
                    <td className="px-2 py-2 whitespace-nowrap">
                      {row.endedAt
                        ? formatJalaliDateTime(row.endedAt)
                        : row.status === "active" || row.status === "paused"
                          ? "در حال بازی"
                          : "—"}
                    </td>
                  </tr>
                ))}
                {(report?.sessions ?? []).length === 0 && (
                  <tr>
                    <td colSpan={8} className="px-2 py-6 text-center text-[var(--text-secondary)]">
                      هنوز سشنی ثبت نشده است.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>

        {loading && !data && (
          <p className="text-sm text-[var(--text-secondary)]">در حال خواندن سالن...</p>
        )}

        {groups.map((group) => (
          <section key={group.type} className="space-y-3">
            <h2 className="text-sm font-bold text-[var(--text-primary)]">
              {TYPE_FA[group.type] || group.type}
              <span className="mr-2 text-xs font-normal text-[var(--text-secondary)]">
                {group.stations.length} سیستم
              </span>
            </h2>
            {group.stations.length === 0 ? (
              <p className="text-xs text-[var(--text-secondary)]">هنوز ایستگاهی ثبت نشده است.</p>
            ) : (
              <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                {group.stations.map((station) => (
                  <div
                    key={station.id}
                    className={`rounded-2xl border p-4 ${STATE_TONE[station.floorState]}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-base font-extrabold">{station.nameFa}</div>
                        <div className="text-[11px] opacity-80">{station.code}</div>
                      </div>
                      <span className="rounded-full border border-current/30 px-2 py-1 text-[11px] font-bold">
                        {STATE_FA[station.floorState]}
                      </span>
                    </div>
                    {(station.floorState === "open" || station.floorState === "paused") && (
                      <LiveElapsed startedAt={station.startedAt} running />
                    )}
                    <div className="mt-3 space-y-1 text-[11px] opacity-90">
                      <div>
                        بازیکن: {station.displayName || station.accountUsername || "—"}
                      </div>
                      <div>
                        تایم مانده:{" "}
                        {station.remainingMinutes == null
                          ? "—"
                          : `${station.remainingMinutes.toLocaleString("fa-IR")} دقیقه`}
                      </div>
                      <div>
                        مبلغ سشن:{" "}
                        {station.chargedAmount
                          ? `${station.chargedAmount.toLocaleString("fa-IR")} تومان`
                          : "—"}
                      </div>
                      <div>
                        مانده شارژ:{" "}
                        {station.creditBalance == null
                          ? "—"
                          : `${station.creditBalance.toLocaleString("fa-IR")} تومان`}
                      </div>
                      <div>
                        نرخ: هر ساعت{" "}
                        {(station.ratePerHour || station.ratePerMinute * 60).toLocaleString("fa-IR")}{" "}
                        تومان
                      </div>
                      <div>
                        حداقل زمان: {(station.minPlayMinutes || 30).toLocaleString("fa-IR")} دقیقه
                      </div>
                      <div>سیستم: {station.lastHostname || "هنوز سینک نشده"}</div>
                      <div>
                        آخرین سیگنال:{" "}
                        {station.lastHeartbeatAt
                          ? formatJalaliDateTime(station.lastHeartbeatAt)
                          : "—"}
                      </div>
                    </div>
                    <div className="mt-4 flex flex-wrap gap-2">
                      {(station.floorState === "locked" || station.floorState === "offline") && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            setOpenFor(station);
                            setMode("guest");
                            setGuestName("مهمان");
                            setCustomerId("");
                            setMinutes(Math.max(station.minPlayMinutes || 30, 30));
                          }}
                          className="rounded-xl bg-emerald-600 px-3 py-2 text-xs font-bold text-white"
                        >
                          باز کردن
                        </button>
                      )}
                      {(station.floorState === "open" || station.floorState === "paused") && (
                        <>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => togglePause(station)}
                            className="rounded-xl bg-amber-600/90 px-3 py-2 text-xs font-bold text-white"
                          >
                            {station.floorState === "paused" ? "ادامه" : "Pause"}
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => closeStation(station)}
                            className="rounded-xl bg-red-600 px-3 py-2 text-xs font-bold text-white"
                          >
                            بستن
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        ))}
      </div>

      {openFor && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <form
            onSubmit={openStation}
            className="w-full max-w-md space-y-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5"
          >
            <div>
              <h3 className="text-lg font-extrabold text-[var(--text-primary)]">
                باز کردن {openFor.nameFa}
              </h3>
              <p className="mt-1 text-xs text-[var(--text-secondary)]">
                مهمان یا عضو باشگاه مشتریان را انتخاب کنید و تایم بگذارید.
              </p>
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setMode("guest")}
                className={`flex-1 rounded-xl px-3 py-2 text-xs font-bold ${
                  mode === "guest" ? "bg-red-600 text-white" : "bg-[var(--bg-elevated)] text-[var(--text-primary)]"
                }`}
              >
                مهمان
              </button>
              <button
                type="button"
                onClick={() => setMode("customer")}
                className={`flex-1 rounded-xl px-3 py-2 text-xs font-bold ${
                  mode === "customer" ? "bg-red-600 text-white" : "bg-[var(--bg-elevated)] text-[var(--text-primary)]"
                }`}
              >
                باشگاه مشتریان
              </button>
            </div>

            {mode === "guest" ? (
              <input
                value={guestName}
                onChange={(e) => setGuestName(e.target.value)}
                placeholder="نام مهمان"
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-transparent px-3 py-2 text-sm"
              />
            ) : (
              <div className="space-y-2">
                <input
                  value={customerQ}
                  onChange={(e) => setCustomerQ(e.target.value)}
                  placeholder="جستجو: نام / موبایل / کد مشتری"
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-transparent px-3 py-2 text-sm"
                />
                <select
                  value={customerId}
                  onChange={(e) =>
                    setCustomerId(e.target.value ? Number(e.target.value) : "")
                  }
                  required
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-transparent px-3 py-2 text-sm"
                >
                  <option value="">انتخاب مشتری باشگاه</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.fullName} · {c.phone} · شارژ {c.creditBalance.toLocaleString("fa-IR")}
                    </option>
                  ))}
                </select>
                {selectedCustomer && (
                  <p className="text-[11px] text-[var(--text-secondary)]">
                    {selectedCustomer.customerCode} · یوزر بازی:{" "}
                    {selectedCustomer.username || "بعد از باز شدن ساخته می‌شود"}
                  </p>
                )}
                <button
                  type="button"
                  onClick={() => setShowCreateCustomer(true)}
                  className="w-full rounded-xl border border-dashed border-sky-500/50 px-3 py-2 text-xs font-bold text-sky-300"
                >
                  + ایجاد سریع مشتری باشگاه
                </button>
              </div>
            )}

            <div>
              <div className="mb-2 text-xs text-[var(--text-secondary)]">
                زمان (حداقل {minPlay.toLocaleString("fa-IR")} دقیقه)
              </div>
              <div className="flex flex-wrap gap-2">
                {[minPlay, 30, 60, 90, 120]
                  .filter((value, index, arr) => value >= minPlay && arr.indexOf(value) === index)
                  .map((value) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => setMinutes(value)}
                    className={`rounded-xl px-3 py-2 text-xs font-bold ${
                      minutes === value
                        ? "bg-red-600 text-white"
                        : "bg-[var(--bg-elevated)] text-[var(--text-primary)]"
                    }`}
                  >
                    {value} دقیقه
                  </button>
                ))}
              </div>
              <input
                type="number"
                min={minPlay}
                max={1440}
                value={minutes}
                onChange={(e) => setMinutes(Math.max(minPlay, Number(e.target.value) || minPlay))}
                className="mt-2 w-full rounded-xl border border-[var(--border-subtle)] bg-transparent px-3 py-2 text-sm"
              />
              <p className="mt-2 text-[11px] text-[var(--text-secondary)]">
                هزینه تقریبی: {costPreview.toLocaleString("fa-IR")} تومان · نرخ ساعتی{" "}
                {(openFor.ratePerHour || openFor.ratePerMinute * 60).toLocaleString("fa-IR")}
              </p>
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setOpenFor(null)}
                className="flex-1 rounded-xl bg-[var(--bg-elevated)] px-3 py-2 text-xs font-bold"
              >
                انصراف
              </button>
              <button
                disabled={busy}
                className="flex-1 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-bold text-white disabled:opacity-60"
              >
                باز کردن سیستم
              </button>
            </div>
          </form>
        </div>
      )}

      {showCreateCustomer && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/75 p-4">
          <form
            onSubmit={createCustomer}
            className="w-full max-w-md space-y-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5"
          >
            <div>
              <h3 className="text-lg font-extrabold text-[var(--text-primary)]">
                ایجاد سریع مشتری باشگاه
              </h3>
              <p className="mt-1 text-xs text-[var(--text-secondary)]">
                مشتری در باشگاه ثبت می‌شود و حساب بازی هم ساخته می‌شود.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input
                required
                value={newCustomer.firstName}
                onChange={(e) =>
                  setNewCustomer((s) => ({ ...s, firstName: e.target.value }))
                }
                placeholder="نام"
                className="rounded-xl border border-[var(--border-subtle)] bg-transparent px-3 py-2 text-sm"
              />
              <input
                required
                value={newCustomer.lastName}
                onChange={(e) =>
                  setNewCustomer((s) => ({ ...s, lastName: e.target.value }))
                }
                placeholder="نام خانوادگی"
                className="rounded-xl border border-[var(--border-subtle)] bg-transparent px-3 py-2 text-sm"
              />
            </div>
            <input
              required
              value={newCustomer.phone}
              onChange={(e) =>
                setNewCustomer((s) => ({ ...s, phone: e.target.value }))
              }
              placeholder="09xxxxxxxxx"
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-transparent px-3 py-2 text-sm"
            />
            <input
              type="number"
              min={0}
              value={newCustomer.openingCredit}
              onChange={(e) =>
                setNewCustomer((s) => ({
                  ...s,
                  openingCredit: Number(e.target.value) || 0,
                }))
              }
              placeholder="شارژ اولیه (تومان)"
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-transparent px-3 py-2 text-sm"
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setShowCreateCustomer(false)}
                className="flex-1 rounded-xl bg-[var(--bg-elevated)] px-3 py-2 text-xs font-bold"
              >
                انصراف
              </button>
              <button
                disabled={busy}
                className="flex-1 rounded-xl bg-sky-700 px-3 py-2 text-xs font-bold text-white disabled:opacity-60"
              >
                ثبت مشتری
              </button>
            </div>
          </form>
        </div>
      )}
    </AppShell>
  );
}
