import { NextResponse } from "next/server";
import { db } from "@/db";
import { users } from "@/db/schema";
import { eq } from "drizzle-orm";
import {
  requireAuth,
  verifyPassword,
  hashPassword,
  getRequestMeta,
} from "@/lib/auth";
import { recordAuditLog } from "@/lib/audit";

export async function POST(req: Request) {
  try {
    const auth = await requireAuth({ allowPendingPasswordChange: true, req });
    if ("error" in auth) return auth.error;

    const body = await req.json();
    const currentPassword = String(body.currentPassword ?? "");
    const newPassword = String(body.newPassword ?? "");

    if (!currentPassword || !newPassword || newPassword.length < 8) {
      return NextResponse.json(
        { error: "رمز عبور جدید باید حداقل ۸ کاراکتر باشد" },
        { status: 400 }
      );
    }

    if (currentPassword === newPassword) {
      return NextResponse.json(
        { error: "رمز عبور جدید نباید با رمز فعلی یکسان باشد" },
        { status: 400 }
      );
    }

    const [userRow] = await db
      .select()
      .from(users)
      .where(eq(users.id, auth.user.id))
      .limit(1);
    if (!userRow) {
      return NextResponse.json({ error: "کاربر یافت نشد" }, { status: 404 });
    }

    const ok = await verifyPassword(currentPassword, userRow.passwordHash);
    if (!ok) {
      return NextResponse.json(
        { error: "رمز عبور فعلی صحیح نیست" },
        { status: 400 }
      );
    }

    const newHash = await hashPassword(newPassword);
    const meta = await getRequestMeta(req);

    await db.transaction(async (tx) => {
      await tx
        .update(users)
        .set({
          passwordHash: newHash,
          mustChangePassword: false,
          updatedAt: new Date(),
        })
        .where(eq(users.id, auth.user.id));

      await recordAuditLog(tx, {
        userId: auth.user.id,
        username: auth.user.username,
        action: "change_password",
        module: "users",
        entityType: "user",
        entityId: auth.user.id,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        description: `تغییر رمز عبور توسط کاربر «${auth.user.username}»`,
      });
    });

    return NextResponse.json({
      ok: true,
      message: "رمز عبور با موفقیت تغییر یافت.",
    });
  } catch (error) {
    console.error("Change password error:", error);
    return NextResponse.json({ error: "خطا در تغییر رمز عبور" }, { status: 500 });
  }
}
