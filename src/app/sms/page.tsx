"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  CheckCircle2,
  MessageSquare,
  Plus,
  RefreshCw,
  Send,
  Settings,
  Trash2,
  Users,
  Wifi,
  WifiOff,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { useAuth } from "@/components/AuthProvider";
import { DataTable, TableColumn } from "@/components/DataTable";
import { JalaliDatePicker } from "@/components/JalaliDatePicker";
import { formatJalaliDateTime, formatNumberFa, toPersianDigits } from "@/lib/jalali";

interface Recipient {
  id: number;
  customerCode: string;
  firstName: string;
  lastName: string;
  phone: string;
  currentDebt?: number;
  totalPayments?: number;
}

interface SmsTemplate {
  id: number;
  title: string;
  category: string;
  body: string;
}

interface SmsHistoryRow {
  id: number;
  recipientPhone: string;
  customerFirstName: string | null;
  customerLastName: string | null;
  messageBody: string;
  providerGroupId: string | null;
  providerMessageId: string | null;
  smsParts: number;
  estimatedCost: number;
  status: string;
  statusTextFa: string;
  errorMessage: string | null;
  sentAt: string;
  senderName: string;
}

export default function SmsPage() {
  const { can, toast } = useAuth();

  const [templates, setTemplates] = useState<SmsTemplate[]>([]);
  const [history, setHistory] = useState<SmsHistoryRow[]>([]);
  const [connection, setConnection] = useState<{
    connected: boolean | null;
    configured: boolean;
    enabled: boolean;
    senderNumber: string;
    message: string;
    credit: unknown;
    tariff: unknown;
  } | null>(null);
  const [checkingConn, setCheckingConn] = useState(false);

  // Audience Builder
  const [audienceMode, setAudienceMode] = useState<
    "manual" | "all" | "by_game" | "debtors" | "by_visit_date" | "by_payment"
  >("manual");
  const [gameCode, setGameCode] = useState("ps5_vip");
  const [days, setDays] = useState("30");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [minPaid, setMinPaid] = useState("");
  const [maxPaid, setMaxPaid] = useState("");

  const [availableCustomers, setAvailableCustomers] = useState<Recipient[]>([]);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [custSearch, setCustSearch] = useState("");

  // Compose
  const [messageBody, setMessageBody] = useState("");
  const [selectedTemplateId, setSelectedTemplateId] = useState<number | null>(null);
  const [sending, setSending] = useState(false);

  // New template
  const [newTplTitle, setNewTplTitle] = useState("");
  const [showNewTpl, setShowNewTpl] = useState(false);

  const loadSmsData = useCallback(async (checkConnection = false) => {
    if (checkConnection) setCheckingConn(true);
    try {
      const res = await fetch(
        `/api/sms${checkConnection ? "?checkConnection=1" : ""}`,
        { cache: "no-store" }
      );
      if (res.ok) {
        const data = await res.json();
        setTemplates(data.templates ?? []);
        setHistory(data.history ?? []);
        setConnection(data.connection ?? null);
      }
    } finally {
      setCheckingConn(false);
    }
  }, []);

  const loadAudience = useCallback(async () => {
    const mode = audienceMode === "manual" ? "all" : audienceMode;
    const p = new URLSearchParams({ previewAudience: mode });
    if (mode === "by_game") {
      p.set("gameCode", gameCode);
      if (days) p.set("days", days);
    }
    if (startDate) p.set("startDate", startDate);
    if (endDate) p.set("endDate", endDate);
    if (minPaid) p.set("minPaid", minPaid);
    if (maxPaid) p.set("maxPaid", maxPaid);

    const res = await fetch(`/api/sms?${p.toString()}`, { cache: "no-store" });
    if (res.ok) {
      const data = await res.json();
      const recs: Recipient[] = data.recipients ?? [];
      setAvailableCustomers(recs);
      if (audienceMode !== "manual") {
        setSelectedIds(recs.map((r) => r.id));
      }
    }
  }, [audienceMode, gameCode, days, startDate, endDate, minPaid, maxPaid]);

  useEffect(() => {
    loadSmsData(false);
  }, [loadSmsData]);

  useEffect(() => {
    loadAudience();
  }, [loadAudience]);

  const smsEstimate = useMemo(() => {
    const len = messageBody.length;
    const isUnicode = /[^\x00-\x7F]/.test(messageBody);
    if (len === 0) return { len: 0, parts: 0, isUnicode };
    const single = isUnicode ? 70 : 160;
    const multi = isUnicode ? 67 : 153;
    const parts = len <= single ? 1 : Math.ceil(len / multi);
    return { len, parts, isUnicode };
  }, [messageBody]);

  const toggleRecipient = (id: number) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleSendSms = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedIds.length === 0) {
      toast("حداقل یک مشتری باید انتخاب شود", "error");
      return;
    }
    if (!messageBody.trim()) {
      toast("متن پیامک را وارد کنید", "error");
      return;
    }
    setSending(true);
    try {
      const res = await fetch("/api/sms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "send",
          customerIds: selectedIds,
          messageBody,
          templateId: selectedTemplateId,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast(data.error || "خطا در ارسال پیامک", "error");
      } else {
        toast(data.message, "success");
        loadSmsData(false);
      }
    } finally {
      setSending(false);
    }
  };

  const handleDeleteTemplate = async (tplId: number, title: string) => {
    if (!window.confirm(`حذف الگوی «${title}» و انتقال به بایگانی حذف‌شده‌ها؟`)) return;
    const res = await fetch("/api/sms", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "delete_template", templateId: tplId }),
    });
    const data = await res.json();
    if (res.ok) {
      toast(data.message, "success");
      loadSmsData(false);
    } else {
      toast(data.error || "خطا", "error");
    }
  };

  const handleSaveTemplate = async () => {
    if (!newTplTitle.trim() || !messageBody.trim()) {
      toast("عنوان الگو و متن پیامک لازم است", "error");
      return;
    }
    const res = await fetch("/api/sms", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "save_template",
        title: newTplTitle.trim(),
        category: "custom",
        body: messageBody.trim(),
      }),
    });
    const data = await res.json();
    if (res.ok) {
      toast("متن آماده ذخیره شد", "success");
      setNewTplTitle("");
      setShowNewTpl(false);
      loadSmsData(false);
    } else {
      toast(data.error || "خطا در ذخیره الگو", "error");
    }
  };

  const handleSyncStatus = async (providerGroupId: string) => {
    const res = await fetch("/api/sms", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "sync_status", providerGroupId }),
    });
    const data = await res.json();
    if (res.ok) {
      toast(data.message, "success");
      loadSmsData(false);
    } else {
      toast(data.error || "خطا در استعلام وضعیت", "error");
    }
  };

  const filteredCustomers = availableCustomers.filter((c) => {
    if (!custSearch.trim()) return true;
    const q = custSearch.trim().toLowerCase();
    return `${c.firstName} ${c.lastName} ${c.phone} ${c.customerCode}`
      .toLowerCase()
      .includes(q);
  });

  const historyColumns: TableColumn<SmsHistoryRow>[] = [
    {
      key: "phone",
      header: "شماره مقصد",
      exportValue: (r) => r.recipientPhone,
      render: (r) => (
        <div className="text-xs">
          <div className="font-bold">{toPersianDigits(r.recipientPhone)}</div>
          {r.customerFirstName && (
            <div className="text-[10px] text-[var(--text-secondary)]">
              {r.customerFirstName} {r.customerLastName}
            </div>
          )}
        </div>
      ),
    },
    {
      key: "messageBody",
      header: "متن پیام",
      exportValue: (r) => r.messageBody,
      render: (r) => (
        <div className="max-w-xs truncate text-xs" title={r.messageBody}>
          {toPersianDigits(r.messageBody)}
        </div>
      ),
    },
    {
      key: "parts",
      header: "تعداد پیامک",
      exportValue: (r) => r.smsParts,
      render: (r) => (
        <span className="text-xs">{formatNumberFa(r.smsParts)} صفحه</span>
      ),
    },
    {
      key: "status",
      header: "وضعیت ارسال",
      exportValue: (r) => r.statusTextFa,
      render: (r) => (
        <div className="text-xs">
          <span
            className={`rounded-lg px-2 py-0.5 font-bold ${
              r.status === "delivered"
                ? "bg-emerald-600/15 text-emerald-400"
                : r.status === "failed" || r.status === "undelivered" || r.status === "filtered"
                ? "bg-red-600/15 text-red-400"
                : "bg-amber-600/15 text-amber-400"
            }`}
          >
            {r.statusTextFa}
          </span>
          {r.errorMessage && (
            <div className="mt-0.5 text-[10px] text-red-400">{r.errorMessage}</div>
          )}
        </div>
      ),
    },
    {
      key: "sentAt",
      header: "تاریخ ارسال",
      sortable: true,
      sortValue: (r) => new Date(r.sentAt).getTime(),
      exportValue: (r) => formatJalaliDateTime(r.sentAt),
      render: (r) => <span className="text-xs">{formatJalaliDateTime(r.sentAt)}</span>,
    },
    {
      key: "sender",
      header: "ارسال‌کننده",
      exportValue: (r) => r.senderName,
      render: (r) => <span className="text-xs">{r.senderName}</span>,
    },
    {
      key: "sync",
      header: "پیگیری",
      render: (r) =>
        r.providerGroupId ? (
          <button
            onClick={() => handleSyncStatus(r.providerGroupId!)}
            className="rounded-lg border border-[var(--border-subtle)] px-2 py-1 text-[10px] hover:border-red-500/50"
          >
            بروزرسانی وضعیت
          </button>
        ) : null,
    },
  ];

  return (
    <AppShell>
      <div className="space-y-5">
        {/* Header & Connection Status */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-red-600/15 text-red-500">
              <MessageSquare className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-extrabold">پنل پیامکی (اتصال رسمی به SMSRaygan)</h1>
              <p className="text-xs text-[var(--text-secondary)]">
                ارسال تکی و گروهی هوشمند از طریق وب‌سرویس رسمی SMSRaygan.com با رهگیری وضعیت تحویل
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {connection && (
              <div
                className={`flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs ${
                  connection.connected === true
                    ? "border-emerald-600/40 bg-emerald-600/10 text-emerald-300"
                    : connection.configured
                    ? "border-amber-600/40 bg-amber-600/10 text-amber-300"
                    : "border-red-600/40 bg-red-600/10 text-red-300"
                }`}
              >
                {connection.connected === true ? (
                  <Wifi className="h-4 w-4" />
                ) : (
                  <WifiOff className="h-4 w-4" />
                )}
                <span>
                  {connection.connected === true
                    ? `متصل | خط: ${toPersianDigits(connection.senderNumber)} | اعتبار: ${toPersianDigits(
                        String(connection.credit ?? "نامشخص")
                      )}`
                    : connection.message}
                </span>
              </div>
            )}

            <button
              onClick={() => loadSmsData(true)}
              disabled={checkingConn}
              className="flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-xs font-bold hover:border-red-500/50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${checkingConn ? "animate-spin" : ""}`} />
              استعلام اتصال و اعتبار
            </button>

            <Link
              href="/settings"
              className="flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs font-bold hover:border-red-500/50"
            >
              <Settings className="h-3.5 w-3.5" />
              تنظیمات وب‌سرویس
            </Link>
          </div>
        </div>

        {/* Audience Selection + Composer Grid */}
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Left 5 cols: Audience Filter */}
          <div className="lg:col-span-5 space-y-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-1.5 text-sm font-extrabold">
                <Users className="h-4 w-4 text-red-500" />
                انتخاب مخاطبان پیامک
              </h2>
              <span className="rounded-lg bg-red-600/15 px-2.5 py-1 text-xs font-bold text-red-400">
                انتخاب‌شده: {formatNumberFa(selectedIds.length)} شماره
              </span>
            </div>

            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
              {[
                { id: "manual", label: "انتخاب دستی / تکی" },
                { id: "all", label: "تمام مشتریان" },
                { id: "by_game", label: "مشتریان یک بازی" },
                { id: "debtors", label: "مشتریان بدهکار" },
                { id: "by_visit_date", label: "بر اساس تاریخ مراجعه" },
                { id: "by_payment", label: "بر اساس پرداختی" },
              ].map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setAudienceMode(m.id as typeof audienceMode)}
                  className={`rounded-xl px-2.5 py-2 text-[11px] font-bold transition ${
                    audienceMode === m.id
                      ? "bg-red-600 text-white"
                      : "border border-[var(--border-subtle)] bg-[var(--bg-primary)] text-[var(--text-secondary)]"
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            {/* Dynamic mode filters */}
            {audienceMode === "by_game" && (
              <div className="grid grid-cols-2 gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] p-2.5">
                <div>
                  <label className="mb-1 block text-[10px] text-[var(--text-secondary)]">
                    نوع بازی
                  </label>
                  <select
                    value={gameCode}
                    onChange={(e) => setGameCode(e.target.value)}
                    className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2 py-1.5 text-xs"
                  >
                    <option value="ps5_eco">PS5 Eco</option>
                    <option value="ps5_vip">PS5 VIP</option>
                    <option value="pc">PC</option>
                    <option value="rc">RC</option>
                    <option value="dart">Dart</option>
                    <option value="cr">CR</option>
                    <option value="vr">VR</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[10px] text-[var(--text-secondary)]">
                    در X روز گذشته
                  </label>
                  <input
                    type="number"
                    value={days}
                    onChange={(e) => setDays(e.target.value)}
                    placeholder="مثلاً 30"
                    className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2 py-1.5 text-xs"
                  />
                </div>
              </div>
            )}

            {audienceMode === "by_visit_date" && (
              <div className="grid grid-cols-2 gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] p-2.5">
                <JalaliDatePicker value={startDate} onChange={setStartDate} placeholder="از تاریخ" />
                <JalaliDatePicker value={endDate} onChange={setEndDate} placeholder="تا تاریخ" />
              </div>
            )}

            {audienceMode === "by_payment" && (
              <div className="grid grid-cols-2 gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] p-2.5">
                <input
                  type="number"
                  value={minPaid}
                  onChange={(e) => setMinPaid(e.target.value)}
                  placeholder="حداقل پرداختی"
                  className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2 py-1.5 text-xs"
                />
                <input
                  type="number"
                  value={maxPaid}
                  onChange={(e) => setMaxPaid(e.target.value)}
                  placeholder="حداکثر پرداختی"
                  className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2 py-1.5 text-xs"
                />
              </div>
            )}

            <input
              value={custSearch}
              onChange={(e) => setCustSearch(e.target.value)}
              placeholder="فیلتر لیست مشتریان بر اساس نام یا موبایل..."
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-xs"
            />

            <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)]">
              <button
                type="button"
                onClick={() => setSelectedIds(filteredCustomers.map((c) => c.id))}
                className="text-red-400 hover:underline"
              >
                انتخاب همه ({formatNumberFa(filteredCustomers.length)})
              </button>
              <button
                type="button"
                onClick={() => setSelectedIds([])}
                className="hover:underline"
              >
                لغو انتخاب همه
              </button>
            </div>

            <div className="max-h-64 space-y-1.5 overflow-y-auto pr-1">
              {filteredCustomers.map((c) => {
                const checked = selectedIds.includes(c.id);
                return (
                  <label
                    key={c.id}
                    className={`flex cursor-pointer items-center justify-between rounded-xl border px-3 py-2 text-xs transition ${
                      checked
                        ? "border-red-600/50 bg-red-600/10"
                        : "border-[var(--border-subtle)] bg-[var(--bg-primary)]"
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleRecipient(c.id)}
                        className="accent-red-600"
                      />
                      <span className="font-bold">
                        {c.firstName} {c.lastName}
                      </span>
                    </div>
                    <span className="font-mono text-[11px] text-[var(--text-secondary)]">
                      {toPersianDigits(c.phone)}
                    </span>
                  </label>
                );
              })}
            </div>
          </div>

          {/* Right 7 cols: Templates & Message Composer */}
          <form
            onSubmit={handleSendSms}
            className="lg:col-span-7 space-y-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-extrabold">متن‌های آماده و ارسال پیامک</h2>
              <button
                type="button"
                onClick={() => setShowNewTpl((s) => !s)}
                className="flex items-center gap-1 rounded-xl border border-[var(--border-subtle)] px-2.5 py-1.5 text-xs hover:border-red-500/50"
              >
                <Plus className="h-3.5 w-3.5" />
                ذخیره متن فعلی به عنوان الگو
              </button>
            </div>

            {showNewTpl && (
              <div className="flex items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] p-2.5">
                <input
                  value={newTplTitle}
                  onChange={(e) => setNewTplTitle(e.target.value)}
                  placeholder="عنوان متن آماده (مثلاً جشنواره تابستانه)..."
                  className="flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-3 py-1.5 text-xs"
                />
                <button
                  type="button"
                  onClick={handleSaveTemplate}
                  className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white"
                >
                  ذخیره الگو
                </button>
              </div>
            )}

            <div className="flex flex-wrap gap-1.5">
              {templates.map((tpl) => (
                <div
                  key={tpl.id}
                  className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs transition ${
                    selectedTemplateId === tpl.id
                      ? "border-red-500 bg-red-600/15 text-red-300"
                      : "border-[var(--border-subtle)] bg-[var(--bg-primary)] text-[var(--text-secondary)]"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedTemplateId(tpl.id);
                      setMessageBody(tpl.body);
                    }}
                    className="hover:text-white"
                  >
                    {tpl.title}
                  </button>
                  {can("sms", "delete") && (
                    <button
                      type="button"
                      onClick={() => handleDeleteTemplate(tpl.id, tpl.title)}
                      className="text-red-400/70 hover:text-red-400"
                      title="حذف الگو"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  )}
                </div>
              ))}
            </div>

            <div>
              <label className="mb-1.5 block text-xs text-[var(--text-secondary)]">
                متن پیامک *
              </label>
              <textarea
                rows={5}
                required
                value={messageBody}
                onChange={(e) => setMessageBody(e.target.value)}
                placeholder="متن پیامک خود را بنویسید یا یکی از متن‌های آماده بالا را انتخاب کنید..."
                className="w-full rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] p-3 text-sm leading-relaxed outline-none focus:border-red-500"
              />
            </div>

            {/* Pre-send Estimate Summary */}
            <div className="grid grid-cols-2 gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] p-3 text-xs sm:grid-cols-4">
              <div>
                <div className="text-[10px] text-[var(--text-secondary)]">شماره‌های انتخاب‌شده</div>
                <div className="font-bold text-red-400">
                  {formatNumberFa(selectedIds.length)} شماره
                </div>
              </div>
              <div>
                <div className="text-[10px] text-[var(--text-secondary)]">طول متن</div>
                <div className="font-bold">{formatNumberFa(smsEstimate.len)} کاراکتر</div>
              </div>
              <div>
                <div className="text-[10px] text-[var(--text-secondary)]">صفحه هر پیامک</div>
                <div className="font-bold">{formatNumberFa(smsEstimate.parts)} پیامک</div>
              </div>
              <div>
                <div className="text-[10px] text-[var(--text-secondary)]">کل پیامک تخمینی</div>
                <div className="font-bold text-emerald-400">
                  {formatNumberFa(selectedIds.length * smsEstimate.parts)} پیامک
                </div>
              </div>
            </div>

            {can("sms", "create") && (
              <button
                type="submit"
                disabled={sending}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-red-600 py-3 text-sm font-bold text-white shadow hover:bg-red-700 disabled:opacity-50"
              >
                <Send className="h-4 w-4" />
                {sending
                  ? "در حال ارسال از طریق SMSRaygan..."
                  : `ارسال پیامک به ${formatNumberFa(selectedIds.length)} مخاطب`}
              </button>
            )}
          </form>
        </div>

        {/* History Table */}
        <div className="space-y-3">
          <h2 className="flex items-center gap-2 text-base font-extrabold">
            <CheckCircle2 className="h-4 w-4 text-red-500" />
            تاریخچه و گزارش وضعیت پیامک‌های ارسالی
          </h2>
          <DataTable
            data={history}
            columns={historyColumns}
            searchPlaceholder="جستجوی شماره مقصد یا متن پیام..."
            exportFilename="no1-sms-history"
            exportTitle="گزارش تاریخچه پیامک‌های ارسالی No1 Tech Club"
            emptyMessage="هنوز پیامکی ارسال نشده است."
          />
        </div>
      </div>
    </AppShell>
  );
}
