"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Lock, LogIn, ShieldCheck, User } from "lucide-react";
import { BrandLogo } from "@/components/BrandLogo";
import { useAuth } from "@/components/AuthProvider";

export default function LoginPage() {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const { completeLogin, toast } = useAuth();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "خطا در ورود به سیستم");
      } else {
        const ok = await completeLogin(data.user, data.sessionToken);
        if (ok) {
          toast("خوش آمدید!", "success");
        } else {
          setError("نشست کاربری تأیید نشد. لطفاً مجدداً تلاش کنید.");
        }
      }
    } catch {
      setError("خطا در برقراری ارتباط با سرور");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-[var(--bg-primary)] px-4 py-10">
      {/* Ambient crimson glow */}
      <div className="pointer-events-none absolute -top-40 left-1/2 h-96 w-96 -translate-x-1/2 rounded-full bg-red-600/15 blur-[120px]" />

      <div className="relative w-full max-w-md rounded-3xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-8 shadow-2xl">
        <div className="mb-6 flex flex-col items-center text-center">
          <BrandLogo size="lg" />
          <h1 className="mt-4 text-xl font-extrabold text-[var(--text-primary)]">
            ورود پرسنل و مدیریت
          </h1>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            این پنل صرفاً مخصوص مدیر و پرسنل رسمی No1 Tech Club است.
          </p>
        </div>

        {error && (
          <div className="mb-4 rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-xs font-medium leading-relaxed text-red-400">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
              نام کاربری
            </label>
            <div className="relative">
              <User className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-secondary)]" />
              <input
                type="text"
                required
                dir="ltr"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="username"
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] py-2.5 pr-10 pl-3 text-left text-sm text-[var(--text-primary)] outline-none transition focus:border-red-500"
              />
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
              رمز عبور
            </label>
            <div className="relative">
              <Lock className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-secondary)]" />
              <input
                type="password"
                required
                dir="ltr"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] py-2.5 pr-10 pl-3 text-left text-sm text-[var(--text-primary)] outline-none transition focus:border-red-500"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-red-600 px-4 py-3 text-sm font-bold text-white shadow-[0_6px_22px_rgba(220,38,38,0.4)] transition hover:bg-red-700 disabled:opacity-50"
          >
            <LogIn className="h-4 w-4" />
            {submitting ? "در حال بررسی..." : "ورود به سیستم"}
          </button>
        </form>

        <div className="mt-6 flex items-center justify-between border-t border-[var(--border-subtle)] pt-4 text-xs">
          <span className="text-[var(--text-secondary)]">پرسنل جدید هستید؟</span>
          <Link
            href="/register"
            className="font-bold text-red-400 transition hover:text-red-300"
          >
            ثبت‌نام پرسنل جدید
          </Link>
        </div>

        <div className="mt-4 flex items-center justify-center gap-1.5 text-[10px] text-[var(--text-secondary)]">
          <ShieldCheck className="h-3.5 w-3.5 text-red-500" />
          <span>دسترسی تمام بخش‌ها تحت نظارت و ثبت در گزارش امنیت سیستم است</span>
        </div>
      </div>
    </div>
  );
}
