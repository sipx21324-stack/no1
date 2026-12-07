import { cookies, headers } from "next/headers";
import { NextResponse } from "next/server";
import crypto from "crypto";
import bcrypt from "bcryptjs";
import { db } from "@/db";
import {
  users,
  roles,
  permissions,
  rolePermissions,
  userPermissionOverrides,
  userSessions,
} from "@/db/schema";
import { eq, and, isNull, gt, inArray, desc } from "drizzle-orm";
import { ensureSystemSeeded } from "./bootstrap";

export const SESSION_COOKIE_NAME = "no1_session";
const SESSION_TTL_HOURS = 24 * 7; // 7 days

export interface AuthUser {
  id: number;
  username: string;
  phone: string;
  fullName: string | null;
  roleId: number;
  roleSlug: string;
  roleNameFa: string;
  status: string;
  mustChangePassword: boolean;
  permissions: string[]; // "module:action"
}

export function hashSessionToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export function generateSessionToken(): string {
  return crypto.randomBytes(32).toString("hex");
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 12);
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export async function getRequestMeta(req?: Request): Promise<{
  ipAddress: string;
  userAgent: string;
}> {
  if (req) {
    const fwd = req.headers.get("x-forwarded-for");
    const realIp = req.headers.get("x-real-ip");
    const ipAddress = (fwd?.split(",")[0] ?? realIp ?? "127.0.0.1").trim();
    const userAgent = req.headers.get("user-agent") ?? "unknown";
    return { ipAddress, userAgent };
  }
  const hdrs = await headers();
  const fwd = hdrs.get("x-forwarded-for");
  const realIp = hdrs.get("x-real-ip");
  const ipAddress = (fwd?.split(",")[0] ?? realIp ?? "127.0.0.1").trim();
  const userAgent = hdrs.get("user-agent") ?? "unknown";
  return { ipAddress, userAgent };
}

export async function getUserPermissions(userId: number, roleId: number, roleSlug: string): Promise<string[]> {
  if (roleSlug === "super_admin") {
    const allPerms = await db.select().from(permissions);
    return allPerms.map((p) => `${p.module}:${p.action}`);
  }

  const roleRows = await db
    .select({
      permId: permissions.id,
      module: permissions.module,
      action: permissions.action,
    })
    .from(rolePermissions)
    .innerJoin(permissions, eq(rolePermissions.permissionId, permissions.id))
    .where(eq(rolePermissions.roleId, roleId));

  const permSet = new Set<string>(roleRows.map((r) => `${r.module}:${r.action}`));

  const overrides = await db
    .select({
      module: permissions.module,
      action: permissions.action,
      granted: userPermissionOverrides.granted,
    })
    .from(userPermissionOverrides)
    .innerJoin(permissions, eq(userPermissionOverrides.permissionId, permissions.id))
    .where(eq(userPermissionOverrides.userId, userId));

  for (const ov of overrides) {
    const key = `${ov.module}:${ov.action}`;
    if (ov.granted) {
      permSet.add(key);
    } else {
      permSet.delete(key);
    }
  }

  return Array.from(permSet);
}

export async function createSession(
  userId: number,
  ipAddress: string,
  userAgent: string
): Promise<{ rawToken: string; expiresAt: Date }> {
  const rawToken = generateSessionToken();
  const tokenHash = hashSessionToken(rawToken);
  const expiresAt = new Date(Date.now() + SESSION_TTL_HOURS * 3600 * 1000);

  await db.insert(userSessions).values({
    tokenHash,
    userId,
    ipAddress,
    userAgent,
    expiresAt,
  });

  return { rawToken, expiresAt };
}

export function isHttpsRequest(req?: Request): boolean {
  if (!req) return false;
  const proto = (req.headers.get("x-forwarded-proto") ?? "").toLowerCase();
  if (proto.includes("https")) return true;
  const origin = (req.headers.get("origin") ?? "").toLowerCase();
  if (origin.startsWith("https://")) return true;
  const referer = (req.headers.get("referer") ?? "").toLowerCase();
  if (referer.startsWith("https://")) return true;
  if (req.url.toLowerCase().startsWith("https://")) return true;
  return false;
}

function extractCookieFromHeader(cookieHeader: string | null, name: string): string | undefined {
  if (!cookieHeader) return undefined;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) {
      const v = part.slice(idx + 1).trim();
      try {
        return decodeURIComponent(v);
      } catch {
        return v;
      }
    }
  }
  return undefined;
}

function extractBearerToken(authHeader: string | null): string | undefined {
  if (!authHeader) return undefined;
  const trimmed = authHeader.trim();
  if (trimmed.toLowerCase().startsWith("bearer ")) {
    const tok = trimmed.slice(7).trim();
    return tok || undefined;
  }
  return undefined;
}

export async function getCandidateTokens(req?: Request): Promise<string[]> {
  const candidates = new Set<string>();
  const add = (val: string | null | undefined) => {
    const v = val?.trim();
    if (v && v.length >= 16) candidates.add(v);
  };

  if (req) {
    add(req.headers.get("x-no1-session"));
    add(req.headers.get("x-club-session"));
    add(extractCookieFromHeader(req.headers.get("cookie"), SESSION_COOKIE_NAME));
    add(extractBearerToken(req.headers.get("authorization")));
  }

  try {
    const cookieStore = await cookies();
    add(cookieStore.get(SESSION_COOKIE_NAME)?.value);
  } catch {
    // ignore outside request async context
  }

  try {
    const hdrs = await headers();
    add(hdrs.get("x-no1-session"));
    add(hdrs.get("x-club-session"));
    add(extractCookieFromHeader(hdrs.get("cookie"), SESSION_COOKIE_NAME));
    add(extractBearerToken(hdrs.get("authorization")));
  } catch {
    // ignore outside request async context
  }

  return Array.from(candidates);
}

export async function getCurrentUser(req?: Request): Promise<AuthUser | null> {
  await ensureSystemSeeded();

  const candidateTokens = await getCandidateTokens(req);
  if (candidateTokens.length === 0) return null;

  const candidateHashes = candidateTokens.map(hashSessionToken);
  const now = new Date();

  const rows = await db
    .select({
      sessionId: userSessions.id,
      userId: users.id,
      username: users.username,
      phone: users.phone,
      fullName: users.fullName,
      roleId: users.roleId,
      status: users.status,
      mustChangePassword: users.mustChangePassword,
      roleSlug: roles.slug,
      roleNameFa: roles.nameFa,
    })
    .from(userSessions)
    .innerJoin(users, eq(userSessions.userId, users.id))
    .innerJoin(roles, eq(users.roleId, roles.id))
    .where(
      and(
        inArray(userSessions.tokenHash, candidateHashes),
        isNull(userSessions.revokedAt),
        gt(userSessions.expiresAt, now)
      )
    )
    .orderBy(desc(userSessions.id))
    .limit(1);

  const row = rows[0];
  if (!row || row.status !== "active") {
    return null;
  }

  const perms = await getUserPermissions(row.userId, row.roleId, row.roleSlug);

  return {
    id: row.userId,
    username: row.username,
    phone: row.phone,
    fullName: row.fullName,
    roleId: row.roleId,
    roleSlug: row.roleSlug,
    roleNameFa: row.roleNameFa,
    status: row.status,
    mustChangePassword: row.mustChangePassword,
    permissions: perms,
  };
}

export function hasPermission(user: AuthUser, module: string, action: string): boolean {
  if (user.roleSlug === "super_admin") return true;
  return user.permissions.includes(`${module}:${action}`);
}

export async function requireAuth(options?: {
  allowPendingPasswordChange?: boolean;
  req?: Request;
}): Promise<{ user: AuthUser } | { error: NextResponse }> {
  const user = await getCurrentUser(options?.req);
  if (!user) {
    return {
      error: NextResponse.json(
        { error: "لطفاً ابتدا وارد حساب کاربری خود شوید" },
        { status: 401 }
      ),
    };
  }
  if (user.mustChangePassword && !options?.allowPendingPasswordChange) {
    return {
      error: NextResponse.json(
        {
          error: "برای ادامه کار باید رمز عبور اولیه خود را تغییر دهید",
          code: "MUST_CHANGE_PASSWORD",
        },
        { status: 403 }
      ),
    };
  }
  return { user };
}

export async function requirePermission(
  module: string,
  action: "view" | "create" | "edit" | "delete" | "export"
): Promise<{ user: AuthUser } | { error: NextResponse }> {
  const auth = await requireAuth();
  if ("error" in auth) return auth;
  if (!hasPermission(auth.user, module, action)) {
    return {
      error: NextResponse.json(
        { error: "شما مجوز دسترسی به این عملیات را ندارید" },
        { status: 403 }
      ),
    };
  }
  return auth;
}

export function setSessionCookie(
  response: NextResponse,
  rawToken: string,
  expiresAt: Date,
  req?: Request
) {
  const isHttps = isHttpsRequest(req);
  response.cookies.set(SESSION_COOKIE_NAME, rawToken, {
    httpOnly: true,
    sameSite: isHttps ? "none" : "lax",
    secure: isHttps,
    partitioned: isHttps ? true : undefined,
    path: "/",
    expires: expiresAt,
  });
}

export function clearSessionCookie(response: NextResponse, req?: Request) {
  const isHttps = isHttpsRequest(req);
  response.cookies.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: isHttps ? "none" : "lax",
    secure: isHttps,
    partitioned: isHttps ? true : undefined,
    path: "/",
    maxAge: 0,
  });
}
