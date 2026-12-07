"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Ban, Gamepad2, Plus, Trash2, X } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { useAuth } from "@/components/AuthProvider";
import { DataTable, TableColumn } from "@/components/DataTable";
import { JalaliDatePicker } from "@/components/JalaliDatePicker";
import {
  formatJalaliDate,
  formatJalaliDateAscii,
  formatNumberFa,
  formatToman,
  toPersianDigits,
} from "@/lib/jalali";

interface GameType {
  id: number;
  code: string;
  nameFa: string;
  hourlyRate: number;
  extraPlayerRate: number;
  isActive: boolean;
}

interface GameSessionRow {
  id: number;
  sessionNumber: string;
  customerId: number;
  customerCode: string;
  customerName: string;
  customerLastName: string;
  customerPhone: string;
  gameCode: string;
  gameNameFa: string;
  sessionDate: string;
  startTime: string;
  endTime: string;
  durationMinutes: number;
  playerCount: number | null;
  basePrice: number;
  discountAmount: number;
  finalAmount: number;
  paidAmount: number;
  remainingAmount: number;
  status: string;
  staffName: string;
  notes: string | null;
}

interface CustomerOption {
  id: number;
  customerCode: string;
  firstName: string;
  lastName: string;
  phone: string;
}

interface DraftGameItem {
  gameTypeId: number;
  startTime: string;
  endTime: string;
  durationMinutes: number;
  playerCount: string;
  basePrice: number;
  discountAmount: number;
  paidAmount: number;
  paymentMethod: string;
  notes: string;
}

function calcMinutesBetween(start: string, end: string): number {
  const [sh, sm] = start.split(":").map(Number);
  const [eh, em] = end.split(":").map(Number);
  if (!Number.isFinite(sh) || !Number.isFinite(eh)) return 60;
  let diff = eh * 60 + (em || 0) - (sh * 60 + (sm || 0));
  if (diff <= 0) diff += 24 * 60;
  return Math.max(1, diff);
}

export default function GamesPage() {
  const { can, settings, toast } = useAuth();
  const unit = settings.currency_unit || "تومان";
  const canEditPrice = can("games", "edit");

  const [sessions, setSessions] = useState<GameSessionRow[]>([]);
  const [gameTypes, setGameTypes] = useState<GameType[]>([]);
  const [customers, setCustomers] = useState<CustomerOption[]>([]);
  const [loading, setLoading] = useState(true);

  // Filters
  const [filterGame, setFilterGame] = useState("");
  const [filterStatus, setFilterStatus] = useState("");
  const [filterStart, setFilterStart] = useState("");
  const [filterEnd, setFilterEnd] = useState("");

  // Create Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [customerId, setCustomerId] = useState("");
  const [custSearch, setCustSearch] = useState("");
  const [sessionDate, setSessionDate] = useState(formatJalaliDateAscii(new Date()));
  const [draftItems, setDraftItems] = useState<DraftGameItem[]>([]);
  const [idempotencyKey, setIdempotencyKey] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const p = new URLSearchParams();
      if (filterGame) p.set("gameCode", filterGame);
      if (filterStatus) p.set("status", filterStatus);
      if (filterStart) p.set("startDate", filterStart);
      if (filterEnd) p.set("endDate", filterEnd);

      const [gRes, cRes] = await Promise.all([
        fetch(`/api/games?${p.toString()}`, { cache: "no-store" }),
        fetch("/api/customers", { cache: "no-store" }),
      ]);
      if (gRes.ok) {
        const gd = await gRes.json();
        setSessions(gd.sessions ?? []);
        setGameTypes(gd.gameTypes ?? []);
      }
      if (cRes.ok) {
        const cd = await cRes.json();
        setCustomers(cd.customers ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, [filterGame, filterStatus, filterStart, filterEnd]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const makeDefaultDraftItem = (gtList: GameType[]): DraftGameItem => {
    const first = gtList.find((g) => g.isActive) ?? gtList[0];
    const rate = first?.hourlyRate ?? 100000;
    return {
      gameTypeId: first?.id ?? 1,
      startTime: "16:00",
      endTime: "17:00",
      durationMinutes: 60,
      playerCount: "2",
      basePrice: rate,
      discountAmount: 0,
      paidAmount: rate,
      paymentMethod: "cash",
      notes: "",
    };
  };

  const openModal = () => {
    setSessionDate(formatJalaliDateAscii(new Date()));
    setDraftItems([makeDefaultDraftItem(gameTypes)]);
    setIdempotencyKey(`gm-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
    setModalOpen(true);
  };

  const recalcRowPrice = (item: DraftGameItem): DraftGameItem => {
    const gt = gameTypes.find((g) => g.id === Number(item.gameTypeId));
    if (!gt) return item;
    const players = item.playerCount ? Number(item.playerCount) : 2;
    const extra =
      players > 2 ? (players - 2) * gt.extraPlayerRate * (item.durationMinutes / 60) : 0;
    const basePrice = Math.round((gt.hourlyRate * item.durationMinutes) / 60 + extra);
    const finalAmt = Math.max(0, basePrice - (item.discountAmount || 0));
    return { ...item, basePrice, paidAmount: finalAmt };
  };

  const updateDraftItem = (idx: number, patch: Partial<DraftGameItem>, autoPrice = true) => {
    setDraftItems((prev) =>
      prev.map((it, i) => {
        if (i !== idx) return it;
        let next = { ...it, ...patch };
        if (patch.startTime !== undefined || patch.endTime !== undefined) {
          next.durationMinutes = calcMinutesBetween(next.startTime, next.endTime);
        }
        if (autoPrice) {
          next = recalcRowPrice(next);
        }
        return next;
      })
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customerId) {
      toast("لطفاً مشتری را انتخاب کنید", "error");
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch("/api/games", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customerId: Number(customerId),
          sessionDate,
          idempotencyKey,
          items: draftItems.map((d) => ({
            ...d,
            playerCount: d.playerCount ? Number(d.playerCount) : null,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast(data.error || "خطا در ثبت بازی", "error");
      } else {
        toast(data.message || "خدمات بازی با موفقیت ثبت شد", "success");
        setModalOpen(false);
        loadData();
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelSession = async (row: GameSessionRow) => {
    const reason = window.prompt(
      `لطفاً دلیل لغو سرویس بازی ${row.sessionNumber} را وارد کنید:`
    );
    if (!reason || !reason.trim()) return;
    const res = await fetch(`/api/games/${row.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cancelReason: reason.trim() }),
    });
    const data = await res.json();
    if (!res.ok) {
      toast(data.error || "خطا در لغو تراکنش", "error");
    } else {
      toast(data.message, "success");
      loadData();
    }
  };

  const filteredCustomerOptions = customers.filter((c) => {
    if (!custSearch.trim()) return true;
    const q = custSearch.trim().toLowerCase();
    return `${c.firstName} ${c.lastName} ${c.phone} ${c.customerCode}`
      .toLowerCase()
      .includes(q);
  });

  const columns: TableColumn<GameSessionRow>[] = [
    {
      key: "sessionNumber",
      header: "شماره سانس",
      sortable: true,
      sortValue: (r) => r.sessionNumber,
      exportValue: (r) => r.sessionNumber,
      render: (r) => (
        <span className="font-mono text-xs text-red-400">
          {toPersianDigits(r.sessionNumber)}
        </span>
      ),
    },
    {
      key: "customer",
      header: "مشتری",
      sortable: true,
      sortValue: (r) => `${r.customerName} ${r.customerLastName}`,
      exportValue: (r) => `${r.customerName} ${r.customerLastName}`,
      render: (r) => (
        <Link
          href={`/customers/${r.customerId}`}
          className="font-bold hover:text-red-400 hover:underline"
        >
          {r.customerName} {r.customerLastName}
          <span className="mr-1.5 text-[10px] text-[var(--text-secondary)]">
            ({toPersianDigits(r.customerPhone)})
          </span>
        </Link>
      ),
    },
    {
      key: "gameNameFa",
      header: "نوع بازی",
      sortable: true,
      sortValue: (r) => r.gameNameFa,
      exportValue: (r) => r.gameNameFa,
      render: (r) => (
        <span className="rounded-lg bg-red-600/15 px-2 py-0.5 text-xs font-bold text-red-400">
          {r.gameNameFa}
        </span>
      ),
    },
    {
      key: "sessionDate",
      header: "تاریخ و ساعت",
      sortable: true,
      sortValue: (r) => new Date(r.sessionDate).getTime(),
      exportValue: (r) => `${formatJalaliDate(r.sessionDate)} (${r.startTime}-${r.endTime})`,
      render: (r) => (
        <div className="text-xs">
          <div>{formatJalaliDate(r.sessionDate)}</div>
          <div className="text-[10px] text-[var(--text-secondary)]">
            {toPersianDigits(`${r.startTime} تا ${r.endTime}`)} (
            {formatNumberFa(r.durationMinutes)} دقیقه)
          </div>
        </div>
      ),
    },
    {
      key: "finalAmount",
      header: "مبلغ نهایی",
      sortable: true,
      sortValue: (r) => r.finalAmount,
      exportValue: (r) => r.finalAmount,
      render: (r) => <span className="text-xs font-bold">{formatToman(r.finalAmount, unit)}</span>,
    },
    {
      key: "paidAmount",
      header: "پرداختی / مانده",
      sortable: true,
      sortValue: (r) => r.remainingAmount,
      exportValue: (r) => r.remainingAmount,
      render: (r) => (
        <div className="text-xs">
          <div className="text-emerald-400">پرداختی: {formatToman(r.paidAmount, unit)}</div>
          {r.remainingAmount > 0 && (
            <div className="font-bold text-red-400">
              بدهی: {formatToman(r.remainingAmount, unit)}
            </div>
          )}
        </div>
      ),
    },
    {
      key: "status",
      header: "وضعیت",
      exportValue: (r) => r.status,
      render: (r) =>
        r.status === "cancelled" ? (
          <span className="rounded-lg bg-zinc-700/40 px-2 py-0.5 text-xs text-zinc-400">
            لغو شده
          </span>
        ) : r.remainingAmount === 0 ? (
          <span className="rounded-lg bg-emerald-600/15 px-2 py-0.5 text-xs font-bold text-emerald-400">
            تسویه‌شده
          </span>
        ) : (
          <span className="rounded-lg bg-amber-600/15 px-2 py-0.5 text-xs font-bold text-amber-400">
            بدهکار
          </span>
        ),
    },
    {
      key: "staffName",
      header: "ثبت‌کننده",
      exportValue: (r) => r.staffName,
      render: (r) => <span className="text-xs">{r.staffName}</span>,
    },
    {
      key: "actions",
      header: "عملیات",
      render: (r) =>
        r.status !== "cancelled" && can("games", "delete") ? (
          <button
            onClick={() => handleCancelSession(r)}
            className="rounded-lg border border-red-600/30 p-1.5 text-red-400 hover:bg-red-600 hover:text-white"
            title="حذف و انتقال به بایگانی (با سند اصلاحی)"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        ) : null,
    },
  ];

  return (
    <AppShell>
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-red-600/15 text-red-500">
              <Gamepad2 className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-extrabold">ثبت و مدیریت خدمات بازی</h1>
              <p className="text-xs text-[var(--text-secondary)]">
                PS5 Eco, PS5 VIP, PC, RC, Dart, CR, VR با محاسبه خودکار قیمت، تخفیف و بدهی
              </p>
            </div>
          </div>

          {can("games", "create") && (
            <button
              onClick={openModal}
              className="flex items-center gap-1.5 rounded-xl bg-red-600 px-4 py-2 text-xs font-bold text-white shadow hover:bg-red-700"
            >
              <Plus className="h-4 w-4" />
              ثبت سرویس بازی جدید
            </button>
          )}
        </div>

        {/* Filters */}
        <div className="grid grid-cols-1 gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-3 sm:grid-cols-2 lg:grid-cols-4">
          <select
            value={filterGame}
            onChange={(e) => setFilterGame(e.target.value)}
            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-xs"
          >
            <option value="">همه بازی‌ها</option>
            {gameTypes.map((gt) => (
              <option key={gt.id} value={gt.code}>
                {gt.nameFa}
              </option>
            ))}
          </select>
          <select
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-xs"
          >
            <option value="">همه وضعیت‌ها</option>
            <option value="settled">تسویه‌شده</option>
            <option value="partial">پرداخت ناقص</option>
            <option value="unpaid">پرداخت‌نشده (بدهکار)</option>
            <option value="cancelled">لغوشده</option>
          </select>
          <JalaliDatePicker value={filterStart} onChange={setFilterStart} placeholder="از تاریخ" />
          <JalaliDatePicker value={filterEnd} onChange={setFilterEnd} placeholder="تا تاریخ" />
        </div>

        <DataTable
          data={sessions}
          columns={columns}
          searchPlaceholder="جستجوی شماره سانس، نام مشتری یا شماره تماس..."
          exportFilename="no1-game-sessions"
          exportTitle="گزارش خدمات بازی No1 Tech Club"
          emptyMessage={loading ? "در حال بارگذاری..." : "خدمت بازی ثبت نشده است."}
        />
      </div>

      {/* Multi-Game Session Registration Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-6 shadow-2xl">
            <div className="mb-4 flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
              <h2 className="text-base font-extrabold">ثبت خدمات بازی مشتری</h2>
              <button
                onClick={() => setModalOpen(false)}
                className="rounded-lg p-1 text-[var(--text-secondary)] hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                    جستجو و انتخاب مشتری *
                  </label>
                  <input
                    value={custSearch}
                    onChange={(e) => setCustSearch(e.target.value)}
                    placeholder="جستجوی نام یا موبایل مشتری..."
                    className="mb-1.5 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-1.5 text-xs"
                  />
                  <select
                    required
                    value={customerId}
                    onChange={(e) => setCustomerId(e.target.value)}
                    className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-xs"
                  >
                    <option value="">-- انتخاب مشتری --</option>
                    {filteredCustomerOptions.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.firstName} {c.lastName} ({toPersianDigits(c.phone)})
                      </option>
                    ))}
                  </select>
                </div>

                <JalaliDatePicker
                  label="تاریخ بازی"
                  value={sessionDate}
                  onChange={setSessionDate}
                />
              </div>

              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold">ردیف‌های خدمات بازی</span>
                  <button
                    type="button"
                    onClick={() =>
                      setDraftItems((p) => [...p, makeDefaultDraftItem(gameTypes)])
                    }
                    className="flex items-center gap-1 rounded-xl border border-red-600/40 bg-red-600/10 px-3 py-1.5 text-xs font-bold text-red-400 hover:bg-red-600/20"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    افزودن خدمت بازی دیگر
                  </button>
                </div>

                {draftItems.map((item, idx) => {
                  const finalAmt = Math.max(0, item.basePrice - item.discountAmount);
                  const remAmt = Math.max(0, finalAmt - item.paidAmount);
                  return (
                    <div
                      key={idx}
                      className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] p-4 space-y-3"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-red-400">
                          خدمت #{toPersianDigits(idx + 1)}
                        </span>
                        {draftItems.length > 1 && (
                          <button
                            type="button"
                            onClick={() =>
                              setDraftItems((p) => p.filter((_, i) => i !== idx))
                            }
                            className="text-red-400 hover:text-red-300"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </div>

                      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                        <div>
                          <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">
                            نوع بازی
                          </label>
                          <select
                            value={item.gameTypeId}
                            onChange={(e) =>
                              updateDraftItem(idx, { gameTypeId: Number(e.target.value) })
                            }
                            className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2.5 py-2 text-xs"
                          >
                            {gameTypes.map((gt) => (
                              <option key={gt.id} value={gt.id}>
                                {gt.nameFa} ({formatToman(gt.hourlyRate, "")})
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">
                            ساعت شروع
                          </label>
                          <input
                            type="time"
                            value={item.startTime}
                            onChange={(e) =>
                              updateDraftItem(idx, { startTime: e.target.value })
                            }
                            className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2.5 py-2 text-xs"
                          />
                        </div>

                        <div>
                          <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">
                            ساعت پایان
                          </label>
                          <input
                            type="time"
                            value={item.endTime}
                            onChange={(e) =>
                              updateDraftItem(idx, { endTime: e.target.value })
                            }
                            className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2.5 py-2 text-xs"
                          />
                        </div>

                        <div>
                          <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">
                            مدت (دقیقه)
                          </label>
                          <input
                            type="number"
                            min={1}
                            value={item.durationMinutes}
                            onChange={(e) =>
                              updateDraftItem(idx, {
                                durationMinutes: Math.max(1, Number(e.target.value) || 1),
                              })
                            }
                            className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2.5 py-2 text-xs"
                          />
                        </div>

                        <div>
                          <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">
                            تعداد نفرات
                          </label>
                          <input
                            type="number"
                            min={1}
                            value={item.playerCount}
                            onChange={(e) =>
                              updateDraftItem(idx, { playerCount: e.target.value })
                            }
                            className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2.5 py-2 text-xs"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                        <div>
                          <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">
                            قیمت پایه (تومان)
                          </label>
                          <input
                            type="number"
                            disabled={!canEditPrice}
                            value={item.basePrice}
                            onChange={(e) =>
                              updateDraftItem(
                                idx,
                                { basePrice: Number(e.target.value) || 0 },
                                false
                              )
                            }
                            className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2.5 py-2 text-xs disabled:opacity-70"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">
                            تخفیف (تومان)
                          </label>
                          <input
                            type="number"
                            min={0}
                            value={item.discountAmount}
                            onChange={(e) =>
                              updateDraftItem(
                                idx,
                                { discountAmount: Number(e.target.value) || 0 },
                                false
                              )
                            }
                            className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2.5 py-2 text-xs"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">
                            پرداخت‌شده (تومان)
                          </label>
                          <input
                            type="number"
                            min={0}
                            max={finalAmt}
                            value={item.paidAmount}
                            onChange={(e) =>
                              updateDraftItem(
                                idx,
                                { paidAmount: Number(e.target.value) || 0 },
                                false
                              )
                            }
                            className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2.5 py-2 text-xs"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">
                            روش پرداخت
                          </label>
                          <select
                            value={item.paymentMethod}
                            onChange={(e) =>
                              updateDraftItem(
                                idx,
                                { paymentMethod: e.target.value },
                                false
                              )
                            }
                            className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2.5 py-2 text-xs"
                          >
                            <option value="cash">نقدی</option>
                            <option value="pos">کارتخوان</option>
                            <option value="card_to_card">کارت به کارت</option>
                          </select>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-2 text-xs">
                        <input
                          value={item.notes}
                          onChange={(e) =>
                            updateDraftItem(idx, { notes: e.target.value }, false)
                          }
                          placeholder="توضیحات این سرویس (اختیاری)..."
                          className="min-w-[200px] flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2.5 py-1.5 text-xs"
                        />
                        <div className="flex items-center gap-3">
                          <span>
                            مبلغ نهایی: <strong>{formatToman(finalAmt, unit)}</strong>
                          </span>
                          <span className={remAmt > 0 ? "font-bold text-red-400" : "text-emerald-400"}>
                            باقی‌مانده (بدهی): {formatToman(remAmt, unit)}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-xl border border-[var(--border-subtle)] px-4 py-2 text-xs font-bold"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-xl bg-red-600 px-6 py-2 text-xs font-bold text-white hover:bg-red-700 disabled:opacity-50"
                >
                  {submitting ? "در حال ثبت..." : "ثبت نهایی خدمات بازی"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </AppShell>
  );
}
