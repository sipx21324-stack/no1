import {
  toJalaali,
  toGregorian,
  jalaaliMonthLength,
  isValidJalaaliDate,
  jalaaliToDateObject,
} from "jalaali-js";

export const JALALI_MONTHS = [
  "فروردین",
  "اردیبهشت",
  "خرداد",
  "تیر",
  "مرداد",
  "شهریور",
  "مهر",
  "آبان",
  "آذر",
  "دی",
  "بهمن",
  "اسفند",
];

export const JALALI_WEEKDAYS_SHORT = ["ش", "ی", "د", "س", "چ", "پ", "ج"];
export const JALALI_WEEKDAYS = [
  "شنبه",
  "یکشنبه",
  "دوشنبه",
  "سه‌شنبه",
  "چهارشنبه",
  "پنجشنبه",
  "جمعه",
];

const PERSIAN_DIGITS = ["۰", "۱", "۲", "۳", "۴", "۵", "۶", "۷", "۸", "۹"];

export function toPersianDigits(input: string | number | null | undefined): string {
  if (input === null || input === undefined) return "";
  return String(input).replace(/\d/g, (d) => PERSIAN_DIGITS[Number(d)] ?? d);
}

export function toEnglishDigits(input: string | number | null | undefined): string {
  if (input === null || input === undefined) return "";
  return String(input)
    .replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 1776))
    .replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 1632));
}

export function formatNumberFa(num: number | string | null | undefined): string {
  const n = Number(num ?? 0);
  if (!Number.isFinite(n)) return "۰";
  const sign = n < 0 ? "-" : "";
  const formatted = Math.abs(Math.round(n)).toLocaleString("en-US");
  return sign + toPersianDigits(formatted.replace(/,/g, "٬"));
}

export function formatToman(
  amount: number | string | null | undefined,
  unit: string = "تومان"
): string {
  const n = Number(amount ?? 0);
  if (!Number.isFinite(n)) return `۰ ${unit}`;
  const formatted = formatNumberFa(n);
  return unit ? `${formatted} ${unit}` : formatted;
}

/**
 * Safely parse and validate non-negative/signed integer Toman amount.
 * Rejects decimals or NaN to prevent floating-point financial errors.
 */
export function parseTomanInt(
  val: unknown,
  { allowNegative = false, allowZero = true, fieldName = "مبلغ" } = {}
): number {
  if (val === undefined || val === null || val === "") {
    if (allowZero) return 0;
    throw new Error(`${fieldName} الزامی است`);
  }
  const normalized = toEnglishDigits(String(val)).replace(/[,٬\s]/g, "");
  if (!/^-?\d+$/.test(normalized)) {
    throw new Error(`${fieldName} باید عدد صحیح به تومان باشد`);
  }
  const num = Number(normalized);
  if (!Number.isSafeInteger(num)) {
    throw new Error(`${fieldName} خارج از محدوده مجاز است`);
  }
  if (!allowNegative && num < 0) {
    throw new Error(`${fieldName} نمی‌تواند منفی باشد`);
  }
  if (!allowZero && num === 0) {
    throw new Error(`${fieldName} باید بزرگتر از صفر باشد`);
  }
  return num;
}

export function getTehranComponents(dateInput: Date | string | number): {
  gy: number;
  gm: number;
  gd: number;
  hour: number;
  minute: number;
  second: number;
} {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(d.getTime())) {
    const now = new Date();
    return {
      gy: now.getFullYear(),
      gm: now.getMonth() + 1,
      gd: now.getDate(),
      hour: now.getHours(),
      minute: now.getMinutes(),
      second: now.getSeconds(),
    };
  }
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: "Asia/Tehran",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    }).formatToParts(d);
    const map: Record<string, number> = {};
    for (const p of parts) {
      if (p.type !== "literal") map[p.type] = Number(p.value);
    }
    return {
      gy: map.year,
      gm: map.month,
      gd: map.day,
      hour: map.hour === 24 ? 0 : map.hour,
      minute: map.minute,
      second: map.second,
    };
  } catch {
    return {
      gy: d.getFullYear(),
      gm: d.getMonth() + 1,
      gd: d.getDate(),
      hour: d.getHours(),
      minute: d.getMinutes(),
      second: d.getSeconds(),
    };
  }
}

export function dateToJalali(dateInput: Date | string | number) {
  const c = getTehranComponents(dateInput);
  const j = toJalaali(c.gy, c.gm, c.gd);
  return { ...j, hour: c.hour, minute: c.minute, second: c.second };
}

export function formatJalaliDate(dateInput: Date | string | number | null | undefined): string {
  if (!dateInput) return "—";
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(d.getTime())) return "—";
  const j = dateToJalali(d);
  const yy = String(j.jy);
  const mm = String(j.jm).padStart(2, "0");
  const dd = String(j.jd).padStart(2, "0");
  return toPersianDigits(`${yy}/${mm}/${dd}`);
}

export function formatJalaliDateAscii(dateInput: Date | string | number): string {
  const j = dateToJalali(dateInput);
  return `${j.jy}/${String(j.jm).padStart(2, "0")}/${String(j.jd).padStart(2, "0")}`;
}

export function formatJalaliDateLong(dateInput: Date | string | number | null | undefined): string {
  if (!dateInput) return "—";
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(d.getTime())) return "—";
  const j = dateToJalali(d);
  const monthName = JALALI_MONTHS[j.jm - 1] ?? "";
  return `${toPersianDigits(j.jd)} ${monthName} ${toPersianDigits(j.jy)}`;
}

export function formatJalaliDateTime(dateInput: Date | string | number | null | undefined): string {
  if (!dateInput) return "—";
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(d.getTime())) return "—";
  const j = dateToJalali(d);
  const yy = String(j.jy);
  const mm = String(j.jm).padStart(2, "0");
  const dd = String(j.jd).padStart(2, "0");
  const hh = String(j.hour).padStart(2, "0");
  const min = String(j.minute).padStart(2, "0");
  return toPersianDigits(`${yy}/${mm}/${dd} - ${hh}:${min}`);
}

export function formatJalaliTime(dateInput: Date | string | number | null | undefined): string {
  if (!dateInput) return "—";
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(d.getTime())) return "—";
  const c = getTehranComponents(d);
  return toPersianDigits(`${String(c.hour).padStart(2, "0")}:${String(c.minute).padStart(2, "0")}`);
}

/**
 * Convert Jalali (jy, jm, jd) in Asia/Tehran (+03:30) to JS Date
 */
export function jalaliToDate(
  jy: number,
  jm: number,
  jd: number,
  endOfDay: boolean = false
): Date {
  const { gy, gm, gd } = toGregorian(jy, jm, jd);
  // Tehran is UTC+03:30 consistently (DST abolished in Iran)
  const isoDate = `${gy}-${String(gm).padStart(2, "0")}-${String(gd).padStart(2, "0")}`;
  const timePart = endOfDay ? "23:59:59.999+03:30" : "00:00:00.000+03:30";
  return new Date(`${isoDate}T${timePart}`);
}

export function parseFlexibleDate(
  input: string | null | undefined,
  endOfDay: boolean = false
): Date | null {
  if (!input) return null;
  const clean = toEnglishDigits(input).trim();
  if (!clean) return null;

  // Match Jalali YYYY/MM/DD or YYYY-MM-DD where year is 13xx or 14xx
  const jMatch = clean.match(/^(13\d{2}|14\d{2})[\/\-](\d{1,2})[\/\-](\d{1,2})$/);
  if (jMatch) {
    const jy = Number(jMatch[1]);
    const jm = Number(jMatch[2]);
    const jd = Number(jMatch[3]);
    if (isValidJalaaliDate(jy, jm, jd)) {
      return jalaliToDate(jy, jm, jd, endOfDay);
    }
  }

  // Fallback ISO / Gregorian date
  const isoMatch = clean.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (isoMatch) {
    const timePart = endOfDay ? "23:59:59.999+03:30" : "00:00:00.000+03:30";
    const parsed = new Date(`${clean}T${timePart}`);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }

  const parsed = new Date(clean);
  if (!Number.isNaN(parsed.getTime())) return parsed;
  return null;
}

export function getTodayJalaliRange(): { start: Date; end: Date } {
  const j = dateToJalali(new Date());
  return {
    start: jalaliToDate(j.jy, j.jm, j.jd, false),
    end: jalaliToDate(j.jy, j.jm, j.jd, true),
  };
}

export function getThisMonthJalaliRange(): { start: Date; end: Date; jy: number; jm: number } {
  const j = dateToJalali(new Date());
  const lastDay = jalaaliMonthLength(j.jy, j.jm);
  return {
    jy: j.jy,
    jm: j.jm,
    start: jalaliToDate(j.jy, j.jm, 1, false),
    end: jalaliToDate(j.jy, j.jm, lastDay, true),
  };
}

export function getThisWeekJalaliRange(): { start: Date; end: Date } {
  const now = new Date();
  const c = getTehranComponents(now);
  const d = new Date(Date.UTC(c.gy, c.gm - 1, c.gd));
  // JS getUTCDay: 0=Sun..6=Sat -> Persian week starts Saturday (6)
  const day = d.getUTCDay();
  const diffToSat = (day + 1) % 7;
  const sat = new Date(d.getTime() - diffToSat * 86400000);
  const fri = new Date(sat.getTime() + 6 * 86400000);
  const jSat = toJalaali(sat.getUTCFullYear(), sat.getUTCMonth() + 1, sat.getUTCDate());
  const jFri = toJalaali(fri.getUTCFullYear(), fri.getUTCMonth() + 1, fri.getUTCDate());
  return {
    start: jalaliToDate(jSat.jy, jSat.jm, jSat.jd, false),
    end: jalaliToDate(jFri.jy, jFri.jm, jFri.jd, true),
  };
}

export function getThisYearJalaliRange(): { start: Date; end: Date; jy: number } {
  const j = dateToJalali(new Date());
  const lastDay = jalaaliMonthLength(j.jy, 12);
  return {
    jy: j.jy,
    start: jalaliToDate(j.jy, 1, 1, false),
    end: jalaliToDate(j.jy, 12, lastDay, true),
  };
}

export { toJalaali, toGregorian, jalaaliMonthLength, isValidJalaaliDate, jalaaliToDateObject };
