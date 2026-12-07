import crypto from "crypto";
import { db } from "@/db";
import { systemSettings } from "@/db/schema";
import { inArray } from "drizzle-orm";
import { toEnglishDigits } from "./jalali";

export interface RayganServerConfig {
  baseUrl: string;
  username: string;
  password: string;
  senderNumber: string;
  enabled: boolean;
}

const RAYGAN_ERROR_MAP: Record<number, string> = {
  0: "عملیات با موفقیت انجام شد",
  1001: "فرمت سند ارسالی صحیح نمی‌باشد",
  1002: "شماره اختصاصی وارد شده معتبر نمی‌باشد",
  1003: "فرمت تاریخ ارسالی صحیح نمی‌باشد",
  1004: "پارامترهای ارسالی معتبر نمی‌باشند",
  2001: "مالکیت شماره اختصاصی برای کاربر معتبر نیست",
  2002: "کاربری مجوز استفاده از وب‌سرویس را ندارد",
  2003: "آدرس IP درخواست‌دهنده غیرمجاز است",
  2004: "تاریخ ارسال در محدوده مجاز نیست",
  2005: "تعداد مخاطبین بیش از حد مجاز است",
  2006: "طول پیام نمی‌تواند بیش از ۱۰ پیامک باشد",
  2007: "مقدار پورت غیرمجاز است",
  2008: "شماره صفحه غیرمجاز است",
  2009: "خطا در واکشی اطلاعات کاربری",
  3001: "خطا در ثبت اطلاعات",
  3002: "خطا در دریافت گروه پیام",
  3003: "اعتبار پنل پیامک کافی نمی‌باشد",
  3004: "سرویس مورد نظر برای اپراتور تعریف نشده است",
  5001: "خطای داخلی سرور سرویس پیامک",
  5002: "در هنگام ارسال پیامک خطایی رخ داده است",
  5003: "خطا در دریافت وضعیت ارسال پیامک",
  5004: "برخی پیام‌ها در هنگام ارسال با خطا مواجه شدند",
};

export function mapRayganErrorCode(code: number | string | undefined, fallback?: string): string {
  const n = Number(code);
  if (Number.isFinite(n) && RAYGAN_ERROR_MAP[n]) {
    return RAYGAN_ERROR_MAP[n];
  }
  return fallback || "خطای نامشخص در ارتباط با سرویس SMSRaygan";
}

export async function getRayganServerConfig(): Promise<RayganServerConfig> {
  const rows = await db
    .select()
    .from(systemSettings)
    .where(
      inArray(systemSettings.key, [
        "sms_base_url",
        "sms_username",
        "sms_password",
        "sms_sender_number",
        "sms_enabled",
      ])
    );

  const map = new Map<string, string>();
  for (const r of rows) map.set(r.key, r.value);

  const baseUrl =
    (map.get("sms_base_url") || process.env.RAYGANSMS_BASE_URL || "https://www.raygansms.com/api/smsAPI")
      .replace(/\/+$/, "");
  const username = map.get("sms_username") || process.env.RAYGANSMS_USERNAME || "";
  const password = map.get("sms_password") || process.env.RAYGANSMS_PASSWORD || "";
  const senderNumber = map.get("sms_sender_number") || process.env.RAYGANSMS_PHONE_NUMBER || "";
  const enabled = (map.get("sms_enabled") || "false") === "true";

  return { baseUrl, username, password, senderNumber, enabled };
}

export function normalizeIranMobile(phone: string): string {
  const digits = toEnglishDigits(phone).replace(/[^\d]/g, "");
  if (digits.startsWith("98") && digits.length === 12) {
    return "0" + digits.slice(2);
  }
  if (digits.startsWith("9") && digits.length === 10) {
    return "0" + digits;
  }
  return digits;
}

export function estimateSmsParts(text: string): {
  charCount: number;
  parts: number;
  isUnicode: boolean;
} {
  const charCount = text.length;
  // Persian / non-ASCII uses UCS-2 (70 chars for 1 part, 67 chars per part afterwards)
  const isUnicode = /[^\x00-\x7F]/.test(text);
  if (charCount === 0) return { charCount: 0, parts: 0, isUnicode };
  const singleLimit = isUnicode ? 70 : 160;
  const multiLimit = isUnicode ? 67 : 153;
  const parts = charCount <= singleLimit ? 1 : Math.ceil(charCount / multiLimit);
  return { charCount, parts, isUnicode };
}

export function makeSmsDedupHash(phone: string, body: string): string {
  const normalized = `${normalizeIranMobile(phone)}::${body.trim()}`;
  return crypto.createHash("sha256").update(normalized).digest("hex");
}

function makeBasicAuthHeader(username: string, password: string): string {
  const token = Buffer.from(`${username}:${password}`, "utf8").toString("base64");
  return `Basic ${token}`;
}

async function callRayganEndpoint(
  cfg: RayganServerConfig,
  endpoint: string,
  payload: Record<string, unknown> = {}
) {
  const url = `${cfg.baseUrl}/${endpoint}`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);

  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        Authorization: makeBasicAuthHeader(cfg.username, cfg.password),
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    const text = await res.text();
    let json: Record<string, unknown> | null = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }

    if (!res.ok) {
      return {
        ok: false,
        code: res.status,
        message: (json?.Message as string) || `خطای HTTP ${res.status} از سرور پیامک`,
        raw: text,
      };
    }

    const code = Number(json?.Code ?? -1);
    return {
      ok: code === 0,
      code,
      message: mapRayganErrorCode(code, json?.Message as string),
      result: json?.Result,
      raw: json,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "خطا در اتصال به سرور SMSRaygan";
    return {
      ok: false,
      code: -1,
      message: msg.includes("aborted")
        ? "مهلت زمانی اتصال به سرور SMSRaygan به پایان رسید"
        : `خطای شبکه در اتصال به SMSRaygan: ${msg}`,
      raw: null,
    };
  } finally {
    clearTimeout(timeout);
  }
}

export async function testRayganConnection() {
  const cfg = await getRayganServerConfig();
  if (!cfg.username || !cfg.password) {
    return {
      connected: false,
      configured: false,
      message: "نام کاربری یا رمز عبور وب‌سرویس SMSRaygan تنظیم نشده است.",
      credit: null,
      tariff: null,
    };
  }

  const creditRes = await callRayganEndpoint(cfg, "GetCredit", {});
  const priceRes = creditRes.ok ? await callRayganEndpoint(cfg, "GetPrices", {}) : null;

  return {
    connected: creditRes.ok,
    configured: true,
    enabled: cfg.enabled,
    senderNumber: cfg.senderNumber,
    baseUrl: cfg.baseUrl,
    message: creditRes.ok
      ? "اتصال به سرویس رسمی SMSRaygan برقرار است."
      : creditRes.message,
    credit: creditRes.ok ? creditRes.result ?? null : null,
    tariff: priceRes?.ok ? priceRes.result ?? null : null,
  };
}

export async function sendRayganSms(params: {
  mobiles: string[];
  message: string;
  userGroupId: string;
}) {
  const cfg = await getRayganServerConfig();
  if (!cfg.enabled) {
    return {
      ok: false,
      errorMessage: "ارسال پیامک در تنظیمات سیستم غیرفعال است.",
      providerGroupId: null,
      perMobileResult: [] as Array<{ mobile: string; providerId: string | null; ok: boolean }>,
    };
  }

  if (!cfg.username || !cfg.password || !cfg.senderNumber) {
    return {
      ok: false,
      errorMessage: "اطلاعات احراز هویت یا شماره خط ارسال‌کننده SMSRaygan تکمیل نشده است.",
      providerGroupId: null,
      perMobileResult: [] as Array<{ mobile: string; providerId: string | null; ok: boolean }>,
    };
  }

  const normalizedMobiles = params.mobiles.map(normalizeIranMobile);
  const unixNow = Math.floor(Date.now() / 1000);

  const sendRes = await callRayganEndpoint(cfg, "SendMessage", {
    PhoneNumber: cfg.senderNumber,
    Message: params.message,
    Mobiles: normalizedMobiles,
    UserGroupID: params.userGroupId,
    SendDateInTimeStamp: unixNow,
  });

  if (!sendRes.ok) {
    return {
      ok: false,
      errorMessage: sendRes.message,
      providerGroupId: null,
      perMobileResult: normalizedMobiles.map((m) => ({
        mobile: m,
        providerId: null,
        ok: false,
      })),
    };
  }

  // Fetch official GroupMessageId for delivery tracking
  let providerGroupId: string | null = null;
  const grpRes = await callRayganEndpoint(cfg, "GetGroupMessageId", {
    groupId: params.userGroupId,
  });
  if (grpRes.ok && grpRes.result) {
    providerGroupId = String(grpRes.result);
  }

  const perMobileResult: Array<{ mobile: string; providerId: string | null; ok: boolean }> = [];
  if (Array.isArray(sendRes.result)) {
    for (const item of sendRes.result as Array<Record<string, unknown>>) {
      const m = normalizeIranMobile(String(item.Mobile ?? ""));
      const id = item.Result ?? item.Id ?? null;
      perMobileResult.push({
        mobile: m,
        providerId: id !== null ? String(id) : null,
        ok: true,
      });
    }
  } else {
    for (const m of normalizedMobiles) {
      perMobileResult.push({
        mobile: m,
        providerId: sendRes.result ? String(sendRes.result) : null,
        ok: true,
      });
    }
  }

  return {
    ok: true,
    errorMessage: null,
    providerGroupId,
    perMobileResult,
  };
}

export function mapRayganDeliveryStatus(rawStatus: string | number): {
  status: "queued" | "sent" | "delivered" | "undelivered" | "filtered" | "failed";
  statusTextFa: string;
} {
  const s = String(rawStatus).trim();
  switch (s) {
    case "0":
    case "1":
      return { status: "delivered", statusTextFa: "رسیده به گوشی" };
    case "2":
      return { status: "undelivered", statusTextFa: "نرسیده به گوشی" };
    case "3":
    case "7":
      return { status: "sent", statusTextFa: "رسیده به مخابرات" };
    case "4":
    case "8":
      return { status: "queued", statusTextFa: "پیام در صف / ارسال شده" };
    case "5":
      return { status: "filtered", statusTextFa: "فیلتر شده" };
    default:
      return { status: "sent", statusTextFa: `وضعیت سرویس (${s})` };
  }
}

export async function fetchRayganGroupStatus(providerGroupId: string) {
  const cfg = await getRayganServerConfig();
  if (!cfg.username || !cfg.password) {
    return { ok: false, message: "احراز هویت پیامک تنظیم نشده است", items: [] };
  }

  const res = await callRayganEndpoint(cfg, "GroupMessageStatus", {
    GroupMessageId: providerGroupId,
  });

  if (!res.ok) {
    return { ok: false, message: res.message, items: [] };
  }

  const items: Array<{ mobile: string; status: string; statusTextFa: string }> = [];
  const results = Array.isArray(res.result) ? (res.result as Array<Record<string, unknown>>) : [];
  for (const r of results) {
    const msgs = Array.isArray(r.ReceivedMsgs)
      ? (r.ReceivedMsgs as Array<Record<string, unknown>>)
      : [];
    for (const m of msgs) {
      const mapped = mapRayganDeliveryStatus(String(m.Status ?? r.StatusCode ?? ""));
      items.push({
        mobile: normalizeIranMobile(String(m.Mobile ?? "")),
        status: mapped.status,
        statusTextFa: mapped.statusTextFa,
      });
    }
  }

  return { ok: true, message: "به‌روزرسانی انجام شد", items };
}
