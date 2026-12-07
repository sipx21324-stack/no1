"use client";

import React, { useState } from "react";
import { formatToman, toPersianDigits } from "@/lib/jalali";

export function StackedBarChart({
  title,
  data,
  unit = "تومان",
}: {
  title: string;
  data: Array<{ label: string; game: number; store: number; total: number }>;
  unit?: string;
}) {
  const [hovered, setHovered] = useState<number | null>(null);
  const maxVal = Math.max(1, ...data.map((d) => d.total));

  return (
    <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4">
      <div className="mb-3 flex items-center justify-between">
        <h3 className="text-sm font-bold text-[var(--text-primary)]">{title}</h3>
        <div className="flex items-center gap-3 text-[11px] text-[var(--text-secondary)]">
          <span className="flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-sm bg-red-600" />
            خدمات بازی
          </span>
          <span className="flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-sm bg-amber-500" />
            فروشگاه
          </span>
        </div>
      </div>

      {data.length === 0 ? (
        <div className="flex h-52 items-center justify-center text-xs text-[var(--text-secondary)]">
          داده‌ای در این بازه زمانی ثبت نشده است.
        </div>
      ) : (
        <div className="relative h-56 pt-6">
          <div className="flex h-44 items-end gap-1.5 overflow-x-auto pb-1">
            {data.map((d, idx) => {
              const totalH = Math.max(4, Math.round((d.total / maxVal) * 100));
              const gamePct = d.total > 0 ? Math.round((d.game / d.total) * 100) : 0;
              const storePct = 100 - gamePct;
              return (
                <div
                  key={d.label + idx}
                  onMouseEnter={() => setHovered(idx)}
                  onMouseLeave={() => setHovered(null)}
                  className="group relative flex min-w-[26px] flex-1 flex-col items-center h-full justify-end"
                >
                  {hovered === idx && (
                    <div className="absolute -top-2 z-20 whitespace-nowrap rounded-xl border border-red-500/40 bg-zinc-950 px-2.5 py-1.5 text-[10px] text-white shadow-xl">
                      <div className="font-bold text-red-400">{toPersianDigits(d.label)}</div>
                      <div>بازی: {formatToman(d.game, unit)}</div>
                      <div>فروشگاه: {formatToman(d.store, unit)}</div>
                      <div className="border-t border-zinc-800 pt-0.5 font-bold">
                        کل: {formatToman(d.total, unit)}
                      </div>
                    </div>
                  )}
                  <div
                    className="flex w-full max-w-[32px] flex-col overflow-hidden rounded-t-md transition-all group-hover:brightness-110"
                    style={{ height: `${totalH}%` }}
                  >
                    <div
                      className="w-full bg-amber-500"
                      style={{ height: `${storePct}%` }}
                    />
                    <div
                      className="w-full bg-red-600"
                      style={{ height: `${gamePct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
          <div className="mt-1.5 flex justify-between text-[10px] text-[var(--text-secondary)]">
            <span>{toPersianDigits(data[0]?.label)}</span>
            {data.length > 2 && (
              <span>{toPersianDigits(data[Math.floor(data.length / 2)]?.label)}</span>
            )}
            <span>{toPersianDigits(data[data.length - 1]?.label)}</span>
          </div>
        </div>
      )}
    </div>
  );
}

export function HorizontalRankChart({
  title,
  items,
  accentClass = "bg-gradient-to-l from-red-600 to-rose-500",
  unit = "تومان",
  emptyText = "داده‌ای برای نمایش وجود ندارد.",
}: {
  title: string;
  items: Array<{ label: string; value: number; subLabel?: string }>;
  accentClass?: string;
  unit?: string;
  emptyText?: string;
}) {
  const maxVal = Math.max(1, ...items.map((i) => Math.abs(i.value)));

  return (
    <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4">
      <h3 className="mb-3 text-sm font-bold text-[var(--text-primary)]">{title}</h3>
      {items.length === 0 ? (
        <div className="flex h-48 items-center justify-center text-xs text-[var(--text-secondary)]">
          {emptyText}
        </div>
      ) : (
        <div className="space-y-2.5">
          {items.map((it, idx) => {
            const pct = Math.max(3, Math.round((Math.abs(it.value) / maxVal) * 100));
            return (
              <div key={it.label + idx} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-[var(--text-primary)] truncate max-w-[55%]">
                    {toPersianDigits(it.label)}
                    {it.subLabel && (
                      <span className="mr-1.5 text-[10px] text-[var(--text-secondary)]">
                        ({toPersianDigits(it.subLabel)})
                      </span>
                    )}
                  </span>
                  <span className="font-bold text-[var(--text-primary)]">
                    {formatToman(it.value, unit)}
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]">
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${accentClass}`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function ComparisonBarChart({
  title,
  items,
  unit = "تومان",
}: {
  title: string;
  items: Array<{ label: string; current: number; previous: number }>;
  unit?: string;
}) {
  const maxVal = Math.max(1, ...items.flatMap((i) => [i.current, i.previous]));

  return (
    <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4">
      <div className="mb-3 flex items-center justify-between">
        <h3 className="text-sm font-bold text-[var(--text-primary)]">{title}</h3>
        <div className="flex items-center gap-3 text-[11px] text-[var(--text-secondary)]">
          <span className="flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-sm bg-red-600" />
            دوره فعلی
          </span>
          <span className="flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-sm bg-zinc-500" />
            دوره قبل
          </span>
        </div>
      </div>

      <div className="space-y-3">
        {items.map((it) => {
          const curPct = Math.max(2, Math.round((it.current / maxVal) * 100));
          const prevPct = Math.max(2, Math.round((it.previous / maxVal) * 100));
          return (
            <div key={it.label} className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-[var(--text-primary)]">{it.label}</span>
                <span className="text-[11px] text-[var(--text-secondary)]">
                  فعلی: <strong className="text-red-400">{formatToman(it.current, unit)}</strong> |
                  قبلی: {formatToman(it.previous, unit)}
                </span>
              </div>
              <div className="space-y-1">
                <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]">
                  <div
                    className="h-full rounded-full bg-red-600 transition-all"
                    style={{ width: `${curPct}%` }}
                  />
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]">
                  <div
                    className="h-full rounded-full bg-zinc-500 transition-all"
                    style={{ width: `${prevPct}%` }}
                  />
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
