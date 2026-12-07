import { NextResponse } from "next/server";
import { db } from "@/db";
import { users, roles, loginLogs } from "@/db/schema";
import { eq } from "drizzle-orm";
import { ensureSystemSeeded } from "@/lib/bootstrap";
import {
  verifyPassword,
  createSession,
  setSessionCookie,
  getRequestMeta,
  getUserPermissions,
} from "@/lib/auth";

export async function POST(req: Request) {
  try {
    await ensureSystemSeeded();
    const body = await req.json();
    const username = String(body.username ?? "").trim().toLowerCase();
    const password = String(body.password ?? "");
    const meta = await getRequestMeta(req);

    if (!username || !password) {
      return NextResponse.json(
        { error: "نام کاربری و رمز عبور الزامی است" },
        { status: 400 }
      );
    }

    const rows = await db
      .select({
        user: users,
        roleSlug: roles.slug,
        roleNameFa: roles.nameFa,
      })
      .from(users)
      .innerJoin(roles, eq(users.roleId, roles.id))
      .where(eq(users.username, username))
      .limit(1);

    const found = rows[0];
    if (!found) {
      await db.insert(loginLogs).values({
        usernameAttempted: username,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        success: false,
        failureReason: "نام کاربری یافت نشد",
      });
      return NextResponse.json(
        { error: "نام کاربری یا رمز عبور اشتباه است" },
        { status: 401 }
      );
    }

    const user = found.user;

    // Rate limiting / lock check
    if (user.lockedUntil && user.lockedUntil > new Date()) {
      await db.insert(loginLogs).values({
        userId: user.id,
        usernameAttempted: username,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        success: false,
        failureReason: "قفل موقت به دلیل تلاش ناموفق متعدد",
      });
      return NextResponse.json(
        { error: "حساب به دلیل تلاش‌های ناموفق متعدد موقتاً قفل شده است. لطفاً دقایقی دیگر تلاش کنید." },
        { status: 429 }
      );
    }

    const validPassword = await verifyPassword(password, user.passwordHash);
    if (!validPassword) {
      const nextFails = user.failedLoginAttempts + 1;
      const lockedUntil =
        nextFails >= 5 ? new Date(Date.now() + 10 * 60 * 1000) : null;

      await db
        .update(users)
        .set({
          failedLoginAttempts: nextFails,
          lockedUntil,
          updatedAt: new Date(),
        })
        .where(eq(users.id, user.id));

      await db.insert(loginLogs).values({
        userId: user.id,
        usernameAttempted: username,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        success: false,
        failureReason: "رمز عبور نادرست",
      });

      return NextResponse.json(
        { error: "نام کاربری یا رمز عبور اشتباه است" },
        { status: 401 }
      );
    }

    // Account status checks
    if (user.status === "pending") {
      await db.insert(loginLogs).values({
        userId: user.id,
        usernameAttempted: username,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        success: false,
        failureReason: "در انتظار تأیید مدیر اصلی",
      });
      return NextResponse.json(
        { error: "حساب کاربری شما در انتظار تأیید مدیر اصلی است." },
        { status: 403 }
      );
    }

    if (user.status === "blocked") {
      await db.insert(loginLogs).values({
        userId: user.id,
        usernameAttempted: username,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        success: false,
        failureReason: "حساب مسدود شده است",
      });
      return NextResponse.json(
        { error: "حساب کاربری شما توسط مدیر اصلی مسدود شده است." },
        { status: 403 }
      );
    }

    if (user.status === "inactive" || user.status === "rejected") {
      await db.insert(loginLogs).values({
        userId: user.id,
        usernameAttempted: username,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        success: false,
        failureReason: `وضعیت حساب: ${user.status}`,
      });
      return NextResponse.json(
        { error: "حساب کاربری شما غیرفعال است یا دسترسی آن حذف شده است." },
        { status: 403 }
      );
    }

    // Success!
    await db
      .update(users)
      .set({
        failedLoginAttempts: 0,
        lockedUntil: null,
        lastLoginAt: new Date(),
        lastLoginIp: meta.ipAddress,
        updatedAt: new Date(),
      })
      .where(eq(users.id, user.id));

    await db.insert(loginLogs).values({
      userId: user.id,
      usernameAttempted: username,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      success: true,
    });

    const { rawToken, expiresAt } = await createSession(
      user.id,
      meta.ipAddress,
      meta.userAgent
    );

    const perms = await getUserPermissions(user.id, user.roleId, found.roleSlug);

    const response = NextResponse.json({
      ok: true,
      sessionToken: rawToken,
      user: {
        id: user.id,
        username: user.username,
        phone: user.phone,
        fullName: user.fullName,
        roleId: user.roleId,
        roleSlug: found.roleSlug,
        roleNameFa: found.roleNameFa,
        mustChangePassword: user.mustChangePassword,
        permissions: perms,
      },
    });
    setSessionCookie(response, rawToken, expiresAt, req);
    return response;
  } catch (error) {
    console.error("Login error:", error);
    return NextResponse.json({ error: "خطا در ورود به سیستم" }, { status: 500 });
  }
}
