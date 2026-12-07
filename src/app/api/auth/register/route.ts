import { NextResponse } from "next/server";
import { db } from "@/db";
import { roles, users } from "@/db/schema";
import { eq } from "drizzle-orm";
import { ensureSystemSeeded } from "@/lib/bootstrap";
import { getRequestMeta, hashPassword } from "@/lib/auth";
import { createNotification } from "@/lib/notifications";
import { recordAuditLog } from "@/lib/audit";
import { toEnglishDigits } from "@/lib/jalali";

export async function POST(req: Request) {
  try {
    await ensureSystemSeeded();
    const body = await req.json();

    const username = String(body.username ?? "").trim().toLowerCase();
    const password = String(body.password ?? "");
    const phone = toEnglishDigits(String(body.phone ?? "")).trim();
    const fullName = body.fullName ? String(body.fullName).trim() : null;

    if (!username || username.length < 3 || !/^[a-z0-9_.-]+$/.test(username)) {
      return NextResponse.json(
        { error: "نام کاربری باید حداقل ۳ کاراکتر و شامل حروف انگلیسی یا عدد باشد" },
        { status: 400 }
      );
    }
    if (!password || password.length < 6) {
      return NextResponse.json(
        { error: "رمز عبور باید حداقل ۶ کاراکتر باشد" },
        { status: 400 }
      );
    }
    if (!phone || !/^09\d{9}$/.test(phone.replace(/[^\d]/g, ""))) {
      return NextResponse.json(
        { error: "شماره تماس معتبر نیست (مثال: 09123456789)" },
        { status: 400 }
      );
    }

    const cleanPhone = phone.replace(/[^\d]/g, "");

    const existing = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.username, username))
      .limit(1);
    if (existing.length > 0) {
      return NextResponse.json(
        { error: "این نام کاربری قبلاً ثبت شده است" },
        { status: 409 }
      );
    }

    const [defaultRole] = await db
      .select()
      .from(roles)
      .where(eq(roles.slug, "staff"))
      .limit(1);
    if (!defaultRole) {
      return NextResponse.json(
        { error: "نقش پیش‌فرض پرسنل یافت نشد" },
        { status: 500 }
      );
    }

    const passwordHash = await hashPassword(password);
    const meta = await getRequestMeta(req);

    const [created] = await db.transaction(async (tx) => {
      const [u] = await tx
        .insert(users)
        .values({
          username,
          passwordHash,
          phone: cleanPhone,
          fullName,
          roleId: defaultRole.id,
          status: "pending",
          mustChangePassword: false,
        })
        .returning({ id: users.id, username: users.username, phone: users.phone });

      await createNotification(tx, {
        type: "user_signup",
        title: "درخواست ثبت‌نام کاربر جدید",
        message: `کاربر جدید با نام کاربری «${username}» و شماره ${cleanPhone} ثبت‌نام کرد و در انتظار تأیید مدیر اصلی است.`,
        severity: "info",
        entityType: "user",
        entityId: u.id,
      });

      await recordAuditLog(tx, {
        userId: u.id,
        username: u.username,
        action: "register",
        module: "users",
        entityType: "user",
        entityId: u.id,
        afterData: { username: u.username, phone: u.phone, status: "pending" },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        description: `ثبت‌نام کاربر جدید «${username}» در انتظار تأیید`,
      });

      return [u];
    });

    return NextResponse.json({
      ok: true,
      userId: created.id,
      message:
        "ثبت‌نام شما با موفقیت انجام شد. اکنون می‌توانید از قسمت ورود وارد حساب کاربری خود شوید. حساب شما پس از تأیید مدیر اصلی فعال خواهد شد.",
    });
  } catch (error) {
    console.error("Register error:", error);
    return NextResponse.json(
      { error: "خطا در ثبت‌نام کاربر" },
      { status: 500 }
    );
  }
}
