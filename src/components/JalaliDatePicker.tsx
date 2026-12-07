"use client";

import React, { useEffect, useRef, useState } from "react";
import { Calendar, ChevronLeft, ChevronRight, X } from "lucide-react";
import {
  dateToJalali,
  JALALI_MONTHS,
  JALALI_WEEKDAYS_SHORT,
  jalaaliMonthLength,
  toEnglishDigits,
  toGregorian,
  toPersianDigits,
} from "@/lib/jalali";

interface JalaliDatePickerProps {
  value: string;
  onChange: (val: string) => void;
  placeholder?: string;
  label?: string;
  className?: string;
}

export function JalaliDatePicker({
  value,
  onChange,
  placeholder = "انتخاب تاریخ شمسی...",
  label,
  className = "",
}: JalaliDatePickerProps) {
  const today = dateToJalali(new Date());
  const [open, setOpen] = useState(false);

  const parseValue = (v: string) => {
    const clean = toEnglishDigits(v).trim();
    const m = clean.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})$/);
    if (m) return { jy: Number(m[1]), jm: Number(m[2]), jd: Number(m[3]) };
    return null;
  };

  const selected = parseValue(value);
  const [viewYear, setViewYear] = useState(selected?.jy ?? today.jy);
  const [viewMonth, setViewMonth] = useState(selected?.jm ?? today.jm);

  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  useEffect(() => {
    if (selected) {
      setViewYear(selected.jy);
      setViewMonth(selected.jm);
    }
  }, [value]);

  const monthDays = jalaaliMonthLength(viewYear, viewMonth);
  const firstGreg = toGregorian(viewYear, viewMonth, 1);
  const firstDate = new Date(firstGreg.gy, firstGreg.gm - 1, firstGreg.gd);
  // Persian week starts Saturday (JS getDay() === 6 => index 0)
  const startOffset = (firstDate.getDay() + 1) % 7;

  const cells: Array<number | null> = [];
  for (let i = 0; i < startOffset; i++) cells.push(null);
  for (let d = 1; d <= monthDays; d++) cells.push(d);

  const selectDay = (day: number) => {
    const formatted = `${viewYear}/${String(viewMonth).padStart(2, "0")}/${String(day).padStart(2, "0")}`;
    onChange(formatted);
    setOpen(false);
  };

  const prevMonth = () => {
    if (viewMonth === 1) {
      setViewYear((y) => y - 1);
      setViewMonth(12);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const nextMonth = () => {
    if (viewMonth === 12) {
      setViewYear((y) => y + 1);
      setViewMonth(1);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      {label && (
        <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
          {label}
        </label>
      )}
      <div className="relative flex items-center">
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          className="flex w-full items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-3 py-2 text-right text-sm text-[var(--text-primary)] transition hover:border-red-500/60"
        >
          <span className={value ? "font-medium" : "text-[var(--text-secondary)] text-xs"}>
            {value ? toPersianDigits(value) : placeholder}
          </span>
          <Calendar className="h-4 w-4 shrink-0 text-red-500" />
        </button>
        {value && (
          <button
            type="button"
            onClick={() => onChange("")}
            title="پاک کردن تاریخ"
            className="absolute left-8 rounded p-0.5 text-[var(--text-secondary)] hover:text-red-400"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {open && (
        <div className="absolute right-0 top-full z-40 mt-1.5 w-72 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-3 shadow-2xl">
          <div className="mb-2 flex items-center justify-between gap-1">
            <button
              type="button"
              onClick={prevMonth}
              className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
            <div className="flex items-center gap-1.5">
              <select
                value={viewMonth}
                onChange={(e) => setViewMonth(Number(e.target.value))}
                className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-2 py-1 text-xs font-bold text-[var(--text-primary)] outline-none"
              >
                {JALALI_MONTHS.map((mName, idx) => (
                  <option key={mName} value={idx + 1}>
                    {mName}
                  </option>
                ))}
              </select>
              <input
                type="number"
                value={viewYear}
                onChange={(e) => {
                  const y = Number(e.target.value);
                  if (y >= 1300 && y <= 1500) setViewYear(y);
                }}
                className="w-16 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-primary)] px-2 py-1 text-center text-xs font-bold text-[var(--text-primary)] outline-none"
              />
            </div>
            <button
              type="button"
              onClick={nextMonth}
              className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
          </div>

          <div className="mb-1 grid grid-cols-7 text-center text-[11px] font-bold text-red-400">
            {JALALI_WEEKDAYS_SHORT.map((w) => (
              <div key={w} className="py-1">
                {w}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-1 text-center">
            {cells.map((day, idx) => {
              if (!day) return <div key={`empty-${idx}`} />;
              const isSelected =
                selected &&
                selected.jy === viewYear &&
                selected.jm === viewMonth &&
                selected.jd === day;
              const isToday =
                today.jy === viewYear && today.jm === viewMonth && today.jd === day;

              return (
                <button
                  key={day}
                  type="button"
                  onClick={() => selectDay(day)}
                  className={`rounded-lg py-1.5 text-xs font-medium transition ${
                    isSelected
                      ? "bg-red-600 font-bold text-white shadow"
                      : isToday
                      ? "border border-red-500/60 text-red-400 hover:bg-red-600/20"
                      : "text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
                  }`}
                >
                  {toPersianDigits(day)}
                </button>
              );
            })}
          </div>

          <div className="mt-2.5 flex items-center justify-between border-t border-[var(--border-subtle)] pt-2">
            <button
              type="button"
              onClick={() => {
                setViewYear(today.jy);
                setViewMonth(today.jm);
                selectDay(today.jd);
              }}
              className="text-xs font-bold text-red-400 hover:text-red-300"
            >
              امروز ({toPersianDigits(`${today.jy}/${today.jm}/${today.jd}`)})
            </button>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              بستن
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
