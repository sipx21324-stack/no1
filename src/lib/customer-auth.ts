import crypto from "crypto";
import bcrypt from "bcryptjs";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { and, eq, gt, isNull } from "drizzle-orm";
import { db, pool } from "@/db";
import {
  customerBalances,
  customerPortalSessions,
  customers,
  gamenetAccounts,
  roles,
  users,
} from "@/db/schema";
import {
  getRequestMeta,
  hashPassword,
  isHttpsRequest,
  verifyPassword,
} from "@/lib/auth";

export const CUSTOMER_SESSION_COOKIE = "no1_customer_session";
const SESSION_TTL_HOURS = 24 * 30;
const BCRYPT_COST = 12;

let schemaReady: Promise<void> | null = null;
let onlineSellerReady: Promise<number> | null = null;

export async function ensureCustomerPortalSchema() {
  if (!schemaReady) {
    schemaReady = (async () => {
      await pool.query(`
        CREATE TABLE IF NOT EXISTS customer_portal_sessions (
          id serial PRIMARY KEY,
          token_hash text NOT NULL UNIQUE,
          customer_id integer NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
          ip_address text,
          user_agent text,
          expires_at timestamptz NOT NULL,
          revoked_at timestamptz,
          created_at timestamptz NOT NULL DEFAULT now()
        )
      `);
    })().catch((err) => {
      schemaReady = null;
      throw err;
    });
  }
  return schemaReady;
}

function hashToken(token: string) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function generateToken() {
  return crypto.randomBytes(32).toString("hex");
}

function normalizePhone(raw: string) {
  const digits = String(raw).replace(/[^\d]/g, "");
  if (/^09\d{9}$/.test(digits)) return digits;
  if (/^9\d{9}$/.test(digits)) return `0${digits}`;
  return digits;
}

export type PortalCustomer = {
  id: number;
  customerCode: string;
  firstName: string;
  lastName: string;
  phone: string;
  fullName: string;
  currentDebt: number;
  creditBalance: number;
  isStaff: boolean;
};

export async function ensureOnlineStoreSellerId(): Promise<number> {
  if (!onlineSellerReady) {
    onlineSellerReady = (async () => {
      const [existing] = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.username, "online_store"))
        .limit(1);
      if (existing) return existing.id;

      const [role] =
        (await db.select({ id: roles.id }).from(roles).where(eq(roles.slug, "super_admin")).limit(1)) ||
        [];
      if (!role) throw new Error("نقش سیستمی برای فروشگاه آنلاین پیدا نشد");

      const passwordHash = await hashPassword(crypto.randomBytes(24).toString("hex"));
      const [created] = await db
        .insert(users)
        .values({
          username: "online_store",
          passwordHash,
          phone: "09000000000",
          fullName: "فروشگاه آنلاین",
          roleId: role.id,
          status: "active",
          mustChangePassword: false,
        })
        .returning({ id: users.id });
      return created.id;
    })().catch((err) => {
      onlineSellerReady = null;
      throw err;
    });
  }
  return onlineSellerReady;
}

async function ensurePlayAccountForCustomer(customer: {
  id: number;
  firstName: string;
  lastName: string;
  phone: string;
}) {
  const [existing] = await db
    .select()
    .from(gamenetAccounts)
    .where(eq(gamenetAccounts.customerId, customer.id))
    .limit(1);
  if (existing) return existing;

  const username = `c${customer.phone}`.slice(0, 32);
  const passwordHash = await bcrypt.hash(customer.phone.slice(-6), BCRYPT_COST);
  const [created] = await db
    .insert(gamenetAccounts)
    .values({
      username,
      passwordHash,
      displayName: `${customer.firstName} ${customer.lastName}`,
      customerId: customer.id,
      creditBalance: 0,
      status: "active",
    })
    .onConflictDoNothing()
    .returning();
  if (created) return created;

  const [again] = await db
    .select()
    .from(gamenetAccounts)
    .where(eq(gamenetAccounts.customerId, customer.id))
    .limit(1);
  return again;
}

export async function loginClubCustomer(input: {
  phone: string;
  password: string;
  req?: Request;
}) {
  await ensureCustomerPortalSchema();
  const phone = normalizePhone(input.phone);
  const password = String(input.password || "");
  if (!/^09\d{9}$/.test(phone)) throw new Error("شماره موبایل معتبر نیست");
  if (password.length < 4) throw new Error("رمز عبور را وارد کنید");

  const [customer] = await db
    .select()
    .from(customers)
    .where(and(eq(customers.phone, phone), isNull(customers.deletedAt)))
    .limit(1);
  if (!customer) throw new Error("حساب باشگاه مشتریان با این شماره پیدا نشد");

  let account = (
    await db
      .select()
      .from(gamenetAccounts)
      .where(eq(gamenetAccounts.customerId, customer.id))
      .limit(1)
  )[0];

  if (!account) {
    if (password !== phone.slice(-6)) {
      throw new Error("رمز عبور اشتباه است. برای ورود اول از ۶ رقم آخر موبایل استفاده کنید");
    }
    account = await ensurePlayAccountForCustomer(customer);
  } else {
    if (account.status !== "active") throw new Error("حساب شما غیرفعال است");
    const ok = await verifyPassword(password, account.passwordHash);
    if (!ok) throw new Error("رمز عبور اشتباه است");
  }

  const rawToken = generateToken();
  const expiresAt = new Date(Date.now() + SESSION_TTL_HOURS * 3600 * 1000);
  const meta = await getRequestMeta(input.req);
  await db.insert(customerPortalSessions).values({
    tokenHash: hashToken(rawToken),
    customerId: customer.id,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
    expiresAt,
  });

  return { rawToken, expiresAt, customer: await getPortalCustomerById(customer.id) };
}

export async function getPortalCustomerById(customerId: number): Promise<PortalCustomer | null> {
  const [row] = await db
    .select({
      id: customers.id,
      customerCode: customers.customerCode,
      firstName: customers.firstName,
      lastName: customers.lastName,
      phone: customers.phone,
      isStaff: customers.isStaff,
      currentDebt: customerBalances.currentDebt,
      creditBalance: customerBalances.creditBalance,
    })
    .from(customers)
    .leftJoin(customerBalances, eq(customerBalances.customerId, customers.id))
    .where(and(eq(customers.id, customerId), isNull(customers.deletedAt)))
    .limit(1);
  if (!row) return null;
  return {
    id: row.id,
    customerCode: row.customerCode,
    firstName: row.firstName,
    lastName: row.lastName,
    phone: row.phone,
    fullName: `${row.firstName} ${row.lastName}`,
    isStaff: row.isStaff,
    currentDebt: Number(row.currentDebt ?? 0),
    creditBalance: Number(row.creditBalance ?? 0),
  };
}

function extractCustomerCookie(cookieHeader: string | null): string | undefined {
  if (!cookieHeader) return undefined;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    if (key !== CUSTOMER_SESSION_COOKIE) continue;
    const raw = part.slice(idx + 1).trim();
    try {
      return decodeURIComponent(raw);
    } catch {
      return raw;
    }
  }
  return undefined;
}

export async function getCustomerFromRequest(req?: Request): Promise<PortalCustomer | null> {
  await ensureCustomerPortalSchema();
  // Never read generic Authorization — ERP staff Bearer tokens collide with customer sessions.
  const candidates: string[] = [];
  const add = (value?: string | null) => {
    const v = value?.trim();
    if (v) candidates.push(v);
  };

  if (req) {
    add(req.headers.get("x-no1-customer-session"));
    add(extractCustomerCookie(req.headers.get("cookie")));
  }
  try {
    const jar = await cookies();
    add(jar.get(CUSTOMER_SESSION_COOKIE)?.value);
  } catch {
    // ignore outside request context
  }

  if (candidates.length === 0) return null;

  for (const token of candidates) {
    const [session] = await db
      .select()
      .from(customerPortalSessions)
      .where(
        and(
          eq(customerPortalSessions.tokenHash, hashToken(token)),
          isNull(customerPortalSessions.revokedAt),
          gt(customerPortalSessions.expiresAt, new Date())
        )
      )
      .limit(1);
    if (session) return getPortalCustomerById(session.customerId);
  }
  return null;
}

export async function requirePortalCustomer(req?: Request) {
  const customer = await getCustomerFromRequest(req);
  if (!customer) {
    return {
      error: NextResponse.json({ error: "لطفاً وارد حساب باشگاه خود شوید" }, { status: 401 }),
    } as const;
  }
  return { customer } as const;
}

export async function revokeCustomerSession(req?: Request) {
  await ensureCustomerPortalSchema();
  const tokens = new Set<string>();
  const add = (value?: string | null) => {
    const v = value?.trim();
    if (v) tokens.add(v);
  };
  if (req) {
    add(req.headers.get("x-no1-customer-session"));
    add(extractCustomerCookie(req.headers.get("cookie")));
  }
  try {
    const jar = await cookies();
    add(jar.get(CUSTOMER_SESSION_COOKIE)?.value);
  } catch {
    // ignore
  }
  for (const token of tokens) {
    await db
      .update(customerPortalSessions)
      .set({ revokedAt: new Date() })
      .where(eq(customerPortalSessions.tokenHash, hashToken(token)));
  }
}

export function setCustomerSessionCookie(
  res: NextResponse,
  token: string,
  expiresAt: Date,
  req?: Request
) {
  const isHttps = isHttpsRequest(req);
  res.cookies.set(CUSTOMER_SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: isHttps ? "none" : "lax",
    secure: isHttps,
    partitioned: isHttps ? true : undefined,
    path: "/",
    expires: expiresAt,
    maxAge: Math.max(1, Math.floor((expiresAt.getTime() - Date.now()) / 1000)),
  });
}

export function clearCustomerSessionCookie(res: NextResponse, req?: Request) {
  const isHttps = isHttpsRequest(req);
  res.cookies.set(CUSTOMER_SESSION_COOKIE, "", {
    httpOnly: true,
    sameSite: isHttps ? "none" : "lax",
    secure: isHttps,
    partitioned: isHttps ? true : undefined,
    path: "/",
    maxAge: 0,
    expires: new Date(0),
  });
}
