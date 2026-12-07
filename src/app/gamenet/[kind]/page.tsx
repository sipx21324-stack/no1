"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { useAuth } from "@/components/AuthProvider";
import { formatJalaliDateTime } from "@/lib/jalali";

const TITLES: Record<string, string> = {
  pc: "ایستگاه‌های PC",
  ps5: "ایستگاه‌های PS5",
  vr: "ایستگاه‌های VR",
};

const SUBTITLES: Record<string, string> = {
  pc: "مدیریت سیستم‌های کامپیوتر، قیمت‌گذاری و دانلود لانچر ویندوز",
  ps5: "مدیریت کنسول‌های PS5، قیمت‌گذاری و دانلود اپ اندروید تی‌وی",
  vr: "مدیریت ایستگاه‌های VR، قیمت‌گذاری و دانلود اپ اندروید تی‌وی",
};

const DEFAULT_HOUR_RATE: Record<string, number> = {
  pc: 90000,
  ps5: 150000,
  vr: 120000,
};

const KIND_ACCENT: Record<string, string> = {
  pc: "from-sky-600/20 via-transparent to-transparent border-sky-500/30",
  ps5: "from-indigo-600/20 via-transparent to-transparent border-indigo-500/30",
  vr: "from-emerald-600/20 via-transparent to-transparent border-emerald-500/30",
};

const OFFLINE_MS = 90_000;

interface StationRow {
  id: number;
  code: string;
  nameFa: string;
  lockState: string;
  ratePerMinute: number;
  ratePerHour: number;
  minPlayMinutes: number;
  lastHeartbeatAt: string | null;
  lastIp: string | null;
  lastHostname: string | null;
  lastOs: string | null;
  localIps: string | null;
  linkMode: string | null;
  launcherVersion: string | null;
  currentSessionId: number | null;
  displayName: string | null;
  accountUsername: string | null;
}

interface Catalog {
  stationType: string;
  categories: Array<{
    id: number;
    nameFa: string;
    games: Array<{ id: number; name: string; slug: string }>;
  }>;
}

type StationStatus = "open" | "paused" | "locked" | "offline";

function stationStatus(station: StationRow): StationStatus {
  const lastBeat = station.lastHeartbeatAt ? new Date(station.lastHeartbeatAt).getTime() : 0;
  const stale = !lastBeat || Date.now() - lastBeat > OFFLINE_MS;
  if (station.currentSessionId && station.lockState === "paused") return "paused";
  if (station.currentSessionId) return "open";
  if (stale) return "offline";
  return "locked";
}

const STATUS_FA: Record<StationStatus, string> = {
  open: "باز",
  paused: "Pause",
  locked: "بسته",
  offline: "آفلاین",
};

const STATUS_TONE: Record<StationStatus, string> = {
  open: "bg-emerald-500/15 text-emerald-300 border-emerald-500/40",
  paused: "bg-amber-500/15 text-amber-200 border-amber-500/40",
  locked: "bg-red-500/10 text-red-300 border-red-500/30",
  offline: "bg-zinc-500/15 text-zinc-400 border-zinc-500/30",
};

const inputClass =
  "w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2.5 text-sm text-[var(--text-primary)] outline-none transition focus:border-red-500/50";

export default function StationKindPage() {
  const params = useParams<{ kind: string }>();
  const kind = String(params.kind ?? "");
  const title = TITLES[kind];
  const { toast } = useAuth();
  const [stations, setStations] = useState<StationRow[]>([]);
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [categoryName, setCategoryName] = useState("");
  const [gameName, setGameName] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [drafts, setDrafts] = useState<
    Record<string, { ratePerHour: number; minPlayMinutes: number; nameFa: string }>
  >({});
  const [savingCode, setSavingCode] = useState<string | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [newCode, setNewCode] = useState("");
  const [newName, setNewName] = useState("");
  const [newRatePerHour, setNewRatePerHour] = useState(DEFAULT_HOUR_RATE.ps5);
  const [newMinPlay, setNewMinPlay] = useState(30);

  const load = useCallback(async () => {
    if (!title) return;
    const [stationRes, catalogRes] = await Promise.all([
      fetch(`/api/gamenet/stations?type=${kind}`, { cache: "no-store" }),
      fetch(`/api/gamenet/catalog?type=${kind}`, { cache: "no-store" }),
    ]);
    if (stationRes.ok) {
      const body = await stationRes.json();
      const list: StationRow[] = body.stations ?? [];
      setStations(list);
      setDrafts((prev) => {
        const next = { ...prev };
        for (const station of list) {
          if (!next[station.code]) {
            next[station.code] = {
              ratePerHour: station.ratePerHour || station.ratePerMinute * 60,
              minPlayMinutes: station.minPlayMinutes || 30,
              nameFa: station.nameFa,
            };
          }
        }
        return next;
      });
    }
    if (catalogRes.ok) setCatalog(await catalogRes.json());
  }, [kind, title]);

  useEffect(() => {
    load();
    const timer = setInterval(load, 5000);
    return () => clearInterval(timer);
  }, [load]);

  useEffect(() => {
    setNewRatePerHour(DEFAULT_HOUR_RATE[kind] ?? 90000);
    setNewMinPlay(30);
    setShowAdd(false);
  }, [kind]);

  const counts = useMemo(() => {
    const statuses = stations.map(stationStatus);
    return {
      total: stations.length,
      open: statuses.filter((s) => s === "open").length,
      paused: statuses.filter((s) => s === "paused").length,
      locked: statuses.filter((s) => s === "locked").length,
      offline: statuses.filter((s) => s === "offline").length,
      games: (catalog?.categories ?? []).reduce((n, c) => n + c.games.length, 0),
    };
  }, [stations, catalog]);

  const linkLabel = (mode: string | null) => {
    if (mode === "lan") return "شبکه داخلی";
    if (mode === "wan") return "اینترنت";
    if (mode === "offline") return "آفلاین";
    return "سینک نشده";
  };

  const downloadPackage = async (code: string, platform: "windows" | "android") => {
    const path =
      platform === "android"
        ? `/api/gamenet/stations/${code}/android-package`
        : `/api/gamenet/stations/${code}/package`;
    const res = await fetch(path, { cache: "no-store" });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      toast(data.error || "دانلود انجام نشد", "error");
      return;
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download =
      platform === "android" ? `NO1-${code}-android-tv.zip` : `NO1-${code}-windows.zip`;
    link.click();
    URL.revokeObjectURL(url);
    toast(
      platform === "android"
        ? "بسته اندروید تی‌وی دانلود شد. توکن قبلی باطل شد."
        : "بسته ویندوز دانلود شد. توکن قبلی باطل شد.",
      "success"
    );
    load();
  };

  const createStation = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/gamenet/stations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        code: newCode,
        nameFa: newName || newCode,
        stationType: kind,
        ratePerHour: newRatePerHour,
        minPlayMinutes: newMinPlay,
      }),
    });
    const data = await res.json();
    if (!res.ok) toast(data.error || "ثبت ایستگاه انجام نشد", "error");
    else {
      toast(`ایستگاه ${data.code} ساخته شد`, "success");
      setNewCode("");
      setNewName("");
      setShowAdd(false);
      load();
    }
  };

  const saveStationPricing = async (code: string) => {
    const draft = drafts[code];
    if (!draft) return;
    setSavingCode(code);
    try {
      const res = await fetch(`/api/gamenet/stations/${code}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ratePerHour: Number(draft.ratePerHour),
          minPlayMinutes: Number(draft.minPlayMinutes),
          nameFa: draft.nameFa,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) toast(data.error || "ذخیره انجام نشد", "error");
      else {
        toast(`تنظیمات ${code} ذخیره شد`, "success");
        setDrafts((prev) => ({
          ...prev,
          [code]: {
            ratePerHour: data.station.ratePerHour,
            minPlayMinutes: data.station.minPlayMinutes,
            nameFa: data.station.nameFa,
          },
        }));
        load();
      }
    } finally {
      setSavingCode(null);
    }
  };

  const addCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/gamenet/catalog", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "category", stationType: kind, nameFa: categoryName }),
    });
    const data = await res.json();
    if (!res.ok) toast(data.error || "ثبت دسته انجام نشد", "error");
    else {
      toast("دسته‌بندی ثبت شد", "success");
      setCategoryName("");
      load();
    }
  };

  const addGame = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/gamenet/catalog", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "game", categoryId: Number(categoryId), name: gameName }),
    });
    const data = await res.json();
    if (!res.ok) toast(data.error || "ثبت بازی انجام نشد", "error");
    else {
      toast("بازی ثبت شد", "success");
      setGameName("");
      load();
    }
  };

  if (!title) {
    return (
      <AppShell>
        <p className="text-sm text-[var(--text-secondary)]">این نوع ایستگاه وجود ندارد.</p>
      </AppShell>
    );
  }

  return (
    <AppShell>
      <div className="space-y-5">
        <header
          className={`overflow-hidden rounded-3xl border bg-gradient-to-l ${KIND_ACCENT[kind] || KIND_ACCENT.pc} bg-[var(--bg-card)] p-5`}
        >
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="text-[11px] font-medium text-[var(--text-secondary)]">مدیریت ایستگاه</div>
              <h1 className="mt-1 text-2xl font-black tracking-tight text-[var(--text-primary)]">
                {title}
              </h1>
              <p className="mt-2 max-w-xl text-sm text-[var(--text-secondary)]">
                {SUBTITLES[kind]}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Link
                href="/dashboard/games"
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs font-bold text-[var(--text-primary)]"
              >
                داشبورد بازی‌ها
              </Link>
              <button
                type="button"
                onClick={() => setShowAdd((v) => !v)}
                className="rounded-xl bg-red-600 px-3 py-2 text-xs font-bold text-white"
              >
                {showAdd ? "بستن فرم" : "+ سیستم جدید"}
              </button>
            </div>
          </div>

          <div className="mt-5 grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
            {[
              ["کل سیستم‌ها", counts.total],
              ["باز", counts.open],
              ["بسته", counts.locked],
              ["آفلاین", counts.offline],
              ["بازی‌ها", counts.games],
            ].map(([label, value]) => (
              <div
                key={String(label)}
                className="rounded-2xl border border-[var(--border-subtle)] bg-black/20 px-3 py-3"
              >
                <div className="text-[11px] text-[var(--text-secondary)]">{label}</div>
                <div className="mt-1 text-2xl font-black text-[var(--text-primary)]">
                  {Number(value).toLocaleString("fa-IR")}
                </div>
              </div>
            ))}
          </div>
        </header>

        {showAdd && (
          <form
            onSubmit={createStation}
            className="rounded-3xl border border-red-500/20 bg-[var(--bg-card)] p-5"
          >
            <h2 className="text-sm font-bold text-[var(--text-primary)]">افزودن سیستم جدید</h2>
            <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
              <label className="space-y-1.5">
                <span className="text-[11px] text-[var(--text-secondary)]">کد سیستم</span>
                <input
                  required
                  value={newCode}
                  onChange={(e) => setNewCode(e.target.value)}
                  placeholder={kind === "ps5" ? "ps5-02" : `${kind}-02`}
                  className={inputClass}
                />
              </label>
              <label className="space-y-1.5">
                <span className="text-[11px] text-[var(--text-secondary)]">نام فارسی</span>
                <input
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="مثلاً سیستم شماره ۲"
                  className={inputClass}
                />
              </label>
              <label className="space-y-1.5">
                <span className="text-[11px] text-[var(--text-secondary)]">قیمت هر ساعت</span>
                <input
                  type="number"
                  min={1000}
                  step={1000}
                  value={newRatePerHour}
                  onChange={(e) => setNewRatePerHour(Number(e.target.value) || 0)}
                  className={inputClass}
                />
              </label>
              <label className="space-y-1.5">
                <span className="text-[11px] text-[var(--text-secondary)]">حداقل زمان (دقیقه)</span>
                <input
                  type="number"
                  min={1}
                  max={1440}
                  value={newMinPlay}
                  onChange={(e) => setNewMinPlay(Number(e.target.value) || 1)}
                  className={inputClass}
                />
              </label>
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAdd(false)}
                className="rounded-xl bg-[var(--bg-elevated)] px-4 py-2 text-xs font-bold"
              >
                انصراف
              </button>
              <button className="rounded-xl bg-red-600 px-4 py-2 text-xs font-bold text-white">
                ثبت سیستم
              </button>
            </div>
          </form>
        )}

        <section className="space-y-3">
          <div className="flex items-end justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-[var(--text-primary)]">سیستم‌ها</h2>
              <p className="mt-1 text-xs text-[var(--text-secondary)]">
                قیمت ساعتی، حداقل زمان بازی و بسته نصب لانچر برای هر سیستم
              </p>
            </div>
          </div>

          {stations.length === 0 ? (
            <div className="rounded-3xl border border-dashed border-[var(--border-subtle)] bg-[var(--bg-card)] px-6 py-12 text-center">
              <p className="text-sm text-[var(--text-secondary)]">هنوز سیستمی ثبت نشده است.</p>
              <button
                type="button"
                onClick={() => setShowAdd(true)}
                className="mt-4 rounded-xl bg-red-600 px-4 py-2 text-xs font-bold text-white"
              >
                اولین سیستم را بسازید
              </button>
            </div>
          ) : (
            <div className="grid gap-4 xl:grid-cols-2">
              {stations.map((station) => {
                const status = stationStatus(station);
                const draft = drafts[station.code] ?? {
                  ratePerHour: station.ratePerHour || station.ratePerMinute * 60,
                  minPlayMinutes: station.minPlayMinutes || 30,
                  nameFa: station.nameFa,
                };
                return (
                  <article
                    key={station.id}
                    className="rounded-3xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-lg font-black text-[var(--text-primary)]">
                            {station.nameFa}
                          </h3>
                          <span
                            className={`rounded-full border px-2.5 py-1 text-[11px] font-bold ${STATUS_TONE[status]}`}
                          >
                            {STATUS_FA[status]}
                          </span>
                        </div>
                        <div className="mt-1 text-xs text-[var(--text-secondary)]">
                          {station.code}
                          {station.displayName || station.accountUsername
                            ? ` · ${station.displayName || station.accountUsername}`
                            : ""}
                        </div>
                      </div>
                      {kind === "pc" ? (
                        <button
                          type="button"
                          onClick={() => downloadPackage(station.code, "windows")}
                          className="rounded-xl bg-red-600 px-3 py-2 text-xs font-bold text-white"
                        >
                          دانلود لانچر ویندوز
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => downloadPackage(station.code, "android")}
                          className="rounded-xl bg-red-600 px-3 py-2 text-xs font-bold text-white"
                        >
                          دانلود اپ اندروید تی‌وی
                        </button>
                      )}
                    </div>

                    <div className="mt-4 grid gap-3 sm:grid-cols-3">
                      <label className="space-y-1.5">
                        <span className="text-[11px] text-[var(--text-secondary)]">نام نمایشی</span>
                        <input
                          value={draft.nameFa}
                          onChange={(e) =>
                            setDrafts((prev) => ({
                              ...prev,
                              [station.code]: { ...draft, nameFa: e.target.value },
                            }))
                          }
                          className={inputClass}
                        />
                      </label>
                      <label className="space-y-1.5">
                        <span className="text-[11px] text-[var(--text-secondary)]">
                          قیمت هر ساعت (تومان)
                        </span>
                        <input
                          type="number"
                          min={1000}
                          step={1000}
                          value={draft.ratePerHour}
                          onChange={(e) =>
                            setDrafts((prev) => ({
                              ...prev,
                              [station.code]: {
                                ...draft,
                                ratePerHour: Number(e.target.value) || 0,
                              },
                            }))
                          }
                          className={inputClass}
                        />
                      </label>
                      <label className="space-y-1.5">
                        <span className="text-[11px] text-[var(--text-secondary)]">
                          حداقل زمان بازی (دقیقه)
                        </span>
                        <input
                          type="number"
                          min={1}
                          max={1440}
                          value={draft.minPlayMinutes}
                          onChange={(e) =>
                            setDrafts((prev) => ({
                              ...prev,
                              [station.code]: {
                                ...draft,
                                minPlayMinutes: Number(e.target.value) || 1,
                              },
                            }))
                          }
                          className={inputClass}
                        />
                      </label>
                    </div>

                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                      <p className="text-[11px] text-[var(--text-secondary)]">
                        هر دقیقه{" "}
                        {Math.round(Number(draft.ratePerHour || 0) / 60).toLocaleString("fa-IR")} تومان
                      </p>
                      <button
                        type="button"
                        disabled={savingCode === station.code}
                        onClick={() => saveStationPricing(station.code)}
                        className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white disabled:opacity-60"
                      >
                        {savingCode === station.code ? "در حال ذخیره..." : "ذخیره تنظیمات"}
                      </button>
                    </div>

                    <div className="mt-4 grid gap-2 rounded-2xl bg-[var(--bg-elevated)] p-3 text-[11px] text-[var(--text-secondary)] sm:grid-cols-2">
                      <div>سیستم: {station.lastHostname || "—"}</div>
                      <div>سیستم‌عامل: {station.lastOs || "—"}</div>
                      <div>آی‌پی محلی: {station.localIps || "—"}</div>
                      <div>آی‌پی سرور: {station.lastIp || "—"}</div>
                      <div>مسیر شبکه: {linkLabel(station.linkMode)}</div>
                      <div>
                        آخرین سینک:{" "}
                        {station.lastHeartbeatAt
                          ? formatJalaliDateTime(station.lastHeartbeatAt)
                          : "—"}
                      </div>
                      {station.launcherVersion && (
                        <div className="sm:col-span-2">نسخه لانچر: {station.launcherVersion}</div>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        <section className="rounded-3xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-[var(--text-primary)]">کاتالوگ بازی‌ها</h2>
              <p className="mt-1 text-xs text-[var(--text-secondary)]">
                دسته‌بندی و بازی‌هایی که روی لانچر این ایستگاه نشان داده می‌شود
              </p>
            </div>
          </div>

          <div className="mt-4 grid gap-3 lg:grid-cols-2">
            {(catalog?.categories ?? []).length === 0 && (
              <p className="text-xs text-[var(--text-secondary)] lg:col-span-2">
                هنوز دسته‌ای ثبت نشده است.
              </p>
            )}
            {(catalog?.categories ?? []).map((category) => (
              <div
                key={category.id}
                className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-red-400">{category.nameFa}</h3>
                  <span className="text-[11px] text-[var(--text-secondary)]">
                    {category.games.length.toLocaleString("fa-IR")} بازی
                  </span>
                </div>
                <ul className="mt-3 space-y-1.5">
                  {category.games.length === 0 && (
                    <li className="text-xs text-[var(--text-secondary)]">بازی‌ای در این دسته نیست.</li>
                  )}
                  {category.games.map((game) => (
                    <li
                      key={game.id}
                      className="rounded-xl bg-black/20 px-3 py-2 text-sm text-[var(--text-primary)]"
                    >
                      {game.name}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>

          <div className="mt-5 grid gap-3 border-t border-[var(--border-subtle)] pt-5 md:grid-cols-2">
            <form onSubmit={addCategory} className="space-y-2 rounded-2xl bg-[var(--bg-elevated)] p-3">
              <div className="text-xs font-bold text-[var(--text-primary)]">افزودن دسته‌بندی</div>
              <div className="flex flex-wrap gap-2">
                <input
                  value={categoryName}
                  onChange={(e) => setCategoryName(e.target.value)}
                  placeholder="مثلاً تیراندازی"
                  className={`min-w-[180px] flex-1 ${inputClass}`}
                />
                <button className="rounded-xl bg-red-600 px-4 py-2 text-xs font-bold text-white">
                  افزودن دسته
                </button>
              </div>
            </form>

            <form onSubmit={addGame} className="space-y-2 rounded-2xl bg-[var(--bg-elevated)] p-3">
              <div className="text-xs font-bold text-[var(--text-primary)]">افزودن بازی</div>
              <div className="flex flex-wrap gap-2">
                <select
                  value={categoryId}
                  onChange={(e) => setCategoryId(e.target.value)}
                  className={`min-w-[140px] ${inputClass}`}
                >
                  <option value="">انتخاب دسته</option>
                  {(catalog?.categories ?? []).map((category) => (
                    <option key={category.id} value={category.id}>
                      {category.nameFa}
                    </option>
                  ))}
                </select>
                <input
                  value={gameName}
                  onChange={(e) => setGameName(e.target.value)}
                  placeholder="نام بازی"
                  className={`min-w-[160px] flex-1 ${inputClass}`}
                />
                <button className="rounded-xl bg-[var(--bg-card)] px-4 py-2 text-xs font-bold text-[var(--text-primary)]">
                  افزودن بازی
                </button>
              </div>
            </form>
          </div>
        </section>
      </div>
    </AppShell>
  );
}
