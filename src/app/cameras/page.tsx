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
  username: string;
  password: string;
  hasPassword: boolean;
  streamPath: string;
  protocol: string;
  authMode: string;
  mjpegUrl: string | null;
  hasMjpegUrl: boolean;
  isActive: boolean;
  sortOrder: number;
  notes: string | null;
  previewRtsp?: string;
  hostIsPrivate?: boolean;
};

const PATH_PRESETS = [
  { label: "/stream", path: "/stream", authMode: "userinfo" },
  {
    label: "query auth (.sdp)",
    path: "/user={username}&password={password}&channel=1&stream=0.sdp",
    authMode: "query",
  },
  { label: "Hikvision 101", path: "/Streaming/Channels/101", authMode: "userinfo" },
  { label: "Hikvision 102", path: "/Streaming/Channels/102", authMode: "userinfo" },
];

const emptyForm = {
  nameFa: "",
  host: "",
  port: 554,
  username: "admin",
  password: "",
  streamPath: "/stream",
  protocol: "rtsp",
  authMode: "userinfo",
  mjpegUrl: "",
  isActive: true,
  sortOrder: 0,
  notes: "",
  pasteUrl: "",
};

function applyPasteUrl(raw: string) {
  const text = raw.trim();
  if (!/^rtsps?:\/\//i.test(text)) return null;
  try {
    const u = new URL(text);
    const protocol = u.protocol.replace(":", "").toLowerCase() === "rtsps" ? "rtsps" : "rtsp";
    const host = u.hostname;
    const port = u.port ? Number(u.port) : 554;
    const username = decodeURIComponent(u.username || "");
    const password = decodeURIComponent(u.password || "");
    let streamPath = `${u.pathname || ""}${u.search || ""}` || "/";
    if (!streamPath.startsWith("/")) streamPath = `/${streamPath}`;
    const authMode = /user=/i.test(streamPath) && /password=/i.test(streamPath) ? "query" : "userinfo";
    return { protocol, host, port, username, password, streamPath, authMode };
  } catch {
    return null;
  }
}

export default function CamerasAdminPage() {
  const { toast, can } = useAuth();
  const [cameras, setCameras] = useState<Camera[]>([]);
  const [form, setForm] = useState(emptyForm);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [testingId, setTestingId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/cameras?secrets=1", { cache: "no-store" });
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
  }, [load]);

  const reset = () => {
    setEditingId(null);
    setForm(emptyForm);
  };

  const startEdit = (camera: Camera) => {
    setEditingId(camera.id);
    setForm({
      nameFa: camera.nameFa,
      host: camera.host,
      port: camera.port,
      username: camera.username,
      password: "",
      streamPath: camera.streamPath,
      protocol: camera.protocol,
      authMode: camera.authMode || "userinfo",
      mjpegUrl: camera.hasMjpegUrl ? "" : "",
      isActive: camera.isActive,
      sortOrder: camera.sortOrder,
      notes: camera.notes || "",
      pasteUrl: "",
    });
  };

  const onPasteUrl = () => {
    const parsed = applyPasteUrl(form.pasteUrl);
    if (!parsed) {
      toast("لینک RTSP معتبر نیست", "error");
      return;
    }
    setForm((s) => ({
      ...s,
      host: parsed.host,
      port: parsed.port,
      protocol: parsed.protocol,
      streamPath: parsed.streamPath,
      authMode: parsed.authMode,
      username: parsed.username || s.username,
      password: parsed.password || s.password,
    }));
    toast("لینک روی فرم اعمال شد", "success");
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!can("cameras", editingId ? "edit" : "create")) {
      toast("مجوز ندارید", "error");
      return;
    }
    setBusy(true);
    try {
      const payload: Record<string, unknown> = {
        nameFa: form.nameFa,
        host: form.host,
        port: form.port,
        username: form.username,
        password: form.password,
        streamPath: form.streamPath,
        protocol: form.protocol,
        authMode: form.authMode,
        isActive: form.isActive,
        sortOrder: form.sortOrder,
        notes: form.notes,
      };
      if (form.mjpegUrl.trim()) payload.mjpegUrl = form.mjpegUrl.trim();
      else if (!editingId) payload.mjpegUrl = null;

      const res = await fetch(editingId ? `/api/cameras/${editingId}` : "/api/cameras", {
        method: editingId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast(body.error || "ذخیره انجام نشد", "error");
        return;
      }
      toast(editingId ? "دوربین به‌روز شد" : "دوربین ثبت شد", "success");
      reset();
      load();
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: number) => {
    if (!can("cameras", "delete")) return;
    if (!window.confirm("حذف این دوربین؟")) return;
    const res = await fetch(`/api/cameras/${id}`, { method: "DELETE" });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) toast(body.error || "حذف انجام نشد", "error");
    else {
      toast("دوربین حذف شد", "success");
      load();
    }
  };

  const testCamera = async (id: number) => {
    setTestingId(id);
    try {
      const res = await fetch(`/api/cameras/${id}/test`, { method: "POST" });
      const body = await res.json().catch(() => ({}));
      if (body.ok) toast(body.message || "اتصال موفق", "success");
      else toast(body.message || body.error || "اتصال ناموفق", "error");
    } finally {
      setTestingId(null);
    }
  };

  return (
    <AppShell>
      <div className="space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4">
          <div>
            <div className="text-[11px] text-[var(--text-secondary)]">پنل ادمین</div>
            <h1 className="text-xl font-extrabold text-[var(--text-primary)]">
              دوربین‌های مدار بسته (RTSP)
            </h1>
            <p className="mt-1 max-w-2xl text-xs text-[var(--text-secondary)]">
              آی‌پی‌های داخلی مثل 192.168.x.x از سرور ابری دیده نمی‌شوند. یا پورت‌فوروارد کنید، یا
              رله LAN را روی PC باشگاه اجرا و آدرس MJPEG را وارد کنید.
            </p>
          </div>
          <Link
            href="/dashboard/cameras"
            className="rounded-xl bg-red-600 px-3 py-2 text-xs font-bold text-white"
          >
            رفتن به داشبورد ۳
          </Link>
        </div>

        <form
          onSubmit={save}
          className="space-y-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4"
        >
          <h2 className="text-sm font-bold text-[var(--text-primary)]">
            {editingId ? "ویرایش دوربین" : "افزودن دوربین"}
          </h2>

          <div className="flex flex-wrap gap-2">
            <input
              value={form.pasteUrl}
              onChange={(e) => setForm((s) => ({ ...s, pasteUrl: e.target.value }))}
              placeholder="چسباندن لینک کامل RTSP..."
              className="min-w-[240px] flex-1 rounded-xl border border-[var(--border-subtle)] bg-transparent px-3 py-2 text-xs"
            />
            <button
              type="button"
              onClick={onPasteUrl}
              className="rounded-xl bg-[var(--bg-elevated)] px-3 py-2 text-xs font-bold"
            >
              اعمال لینک
            </button>
          </div>

          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
            <label className="space-y-1 text-xs">
              <span className="text-[var(--text-secondary)]">نام</span>
              <input
                required
                value={form.nameFa}
                onChange={(e) => setForm((s) => ({ ...s, nameFa: e.target.value }))}
                placeholder="مثلاً سالن اصلی"
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-transparent px-3 py-2"
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="text-[var(--text-secondary)]">IP / Host</span>
              <input
                required
                value={form.host}
                onChange={(e) => setForm((s) => ({ ...s, host: e.target.value }))}
                placeholder="192.168.100.144"
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-transparent px-3 py-2"
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="text-[var(--text-secondary)]">Port</span>
              <input
                type="number"
                min={1}
                max={65535}
                value={form.port}
                onChange={(e) => setForm((s) => ({ ...s, port: Number(e.target.value) || 554 }))}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-transparent px-3 py-2"
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="text-[var(--text-secondary)]">Username</span>
              <input
                value={form.username}
                onChange={(e) => setForm((s) => ({ ...s, username: e.target.value }))}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-transparent px-3 py-2"
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="text-[var(--text-secondary)]">
                Password {editingId ? "(خالی = بدون تغییر)" : ""}
              </span>
              <input
                type="password"
                value={form.password}
                onChange={(e) => setForm((s) => ({ ...s, password: e.target.value }))}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-transparent px-3 py-2"
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="text-[var(--text-secondary)]">حالت احراز هویت</span>
              <select
                value={form.authMode}
                onChange={(e) => setForm((s) => ({ ...s, authMode: e.target.value }))}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-transparent px-3 py-2"
              >
                <option value="userinfo">user:pass@ip (استاندارد)</option>
                <option value="query">داخل مسیر (user=&amp;password=)</option>
              </select>
            </label>
            <label className="space-y-1 text-xs md:col-span-2">
              <span className="text-[var(--text-secondary)]">مسیر استریم RTSP</span>
              <input
                value={form.streamPath}
                onChange={(e) => setForm((s) => ({ ...s, streamPath: e.target.value }))}
                placeholder="/stream"
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-transparent px-3 py-2"
              />
              <div className="mt-1 flex flex-wrap gap-1">
                {PATH_PRESETS.map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() =>
                      setForm((s) => ({ ...s, streamPath: p.path, authMode: p.authMode }))
                    }
                    className="rounded-lg bg-[var(--bg-elevated)] px-2 py-1 text-[10px]"
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </label>
            <label className="space-y-1 text-xs md:col-span-2">
              <span className="text-[var(--text-secondary)]">
                آدرس رله MJPEG (اختیاری — وقتی سرور به RTSP داخلی دسترسی ندارد)
              </span>
              <input
                value={form.mjpegUrl}
                onChange={(e) => setForm((s) => ({ ...s, mjpegUrl: e.target.value }))}
                placeholder="http://IP-عمومی-باشگاه:8787/mjpeg"
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-transparent px-3 py-2"
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="text-[var(--text-secondary)]">ترتیب نمایش</span>
              <input
                type="number"
                value={form.sortOrder}
                onChange={(e) => setForm((s) => ({ ...s, sortOrder: Number(e.target.value) || 0 }))}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-transparent px-3 py-2"
              />
            </label>
          </div>
          <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
            <input
              type="checkbox"
              checked={form.isActive}
              onChange={(e) => setForm((s) => ({ ...s, isActive: e.target.checked }))}
            />
            فعال برای نمایش در داشبورد ۳
          </label>
          <div className="flex gap-2">
            {editingId && (
              <button
                type="button"
                onClick={reset}
                className="rounded-xl bg-[var(--bg-elevated)] px-4 py-2 text-xs font-bold"
              >
                انصراف
              </button>
            )}
            <button
              disabled={busy}
              className="rounded-xl bg-red-600 px-4 py-2 text-xs font-bold text-white disabled:opacity-60"
            >
              {busy ? "در حال ذخیره..." : editingId ? "ذخیره تغییرات" : "ثبت دوربین"}
            </button>
          </div>
        </form>

        <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4">
          <h2 className="text-sm font-bold text-[var(--text-primary)]">لیست دوربین‌ها</h2>
          {loading ? (
            <p className="mt-3 text-xs text-[var(--text-secondary)]">در حال خواندن...</p>
          ) : cameras.length === 0 ? (
            <p className="mt-3 text-xs text-[var(--text-secondary)]">هنوز دوربینی ثبت نشده است.</p>
          ) : (
            <div className="mt-3 space-y-2">
              {cameras.map((camera) => (
                <div
                  key={camera.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border-subtle)] px-3 py-3 text-xs"
                >
                  <div>
                    <div className="font-bold text-[var(--text-primary)]">
                      {camera.nameFa}{" "}
                      <span className={camera.isActive ? "text-emerald-400" : "text-zinc-500"}>
                        ({camera.isActive ? "فعال" : "غیرفعال"})
                      </span>
                      {camera.hostIsPrivate && !camera.hasMjpegUrl && (
                        <span className="mr-2 text-amber-400">· آی‌پی داخلی</span>
                      )}
                    </div>
                    <div className="mt-1 text-[var(--text-secondary)]">
                      {camera.previewRtsp ||
                        `${camera.protocol}://${camera.username}@${camera.host}:${camera.port}${camera.streamPath}`}
                    </div>
                    {camera.hasMjpegUrl && (
                      <div className="mt-1 text-emerald-400">رله MJPEG تنظیم شده</div>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => testCamera(camera.id)}
                      disabled={testingId === camera.id}
                      className="rounded-xl bg-amber-600/20 px-3 py-2 font-bold text-amber-200 disabled:opacity-50"
                    >
                      {testingId === camera.id ? "تست..." : "تست اتصال"}
                    </button>
                    <button
                      type="button"
                      onClick={() => startEdit(camera)}
                      className="rounded-xl bg-[var(--bg-elevated)] px-3 py-2 font-bold"
                    >
                      ویرایش
                    </button>
                    <button
                      type="button"
                      onClick={() => remove(camera.id)}
                      className="rounded-xl bg-red-600/20 px-3 py-2 font-bold text-red-300"
                    >
                      حذف
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </AppShell>
  );
}
