import { NextResponse } from "next/server";
import { db } from "@/db";
import {
  users,
  roles,
  userPermissionOverrides,
  userSessions,
  loginLogs,
  auditLogs,
} from "@/db/schema";
import { desc, eq } from "drizzle-orm";
import { requirePermission, hashPassword, getRequestMeta } from "@/lib/auth";
import { recordAuditLog } from "@/lib/audit";

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requirePermission("users", "view");
    if ("error" in auth) return auth.error;

    const { id } = await params;
    const userId = Number(id);
    if (!Number.isInteger(userId)) {
      return NextResponse.json({ error: "شناسه کاربر نامعتبر است" }, { status: 400 });
    }

    const [userRow] = await db
      .select({
        id: users.id,
        username: users.username,
        phone: users.phone,
        fullName: users.fullName,
        roleId: users.roleId,
        roleSlug: roles.slug,
        roleNameFa: roles.nameFa,
        status: users.status,
        mustChangePassword: users.mustChangePassword,
        approvedAt: users.approvedAt,
        lastLoginAt: users.lastLoginAt,
        lastLoginIp: users.lastLoginIp,
        createdAt: users.createdAt,
      })
      .from(users)
      .innerJoin(roles, eq(users.roleId, roles.id))
      .where(eq(users.id, userId))
      .limit(1);

    if (!userRow) {
      return NextResponse.json({ error: "کاربر یافت نشد" }, { status: 404 });
    }

    const logins = await db
      .select()
      .from(loginLogs)
      .where(eq(loginLogs.userId, userId))
      .orderBy(desc(loginLogs.createdAt))
      .limit(50);

    const activities = await db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.userId, userId))
      .orderBy(desc(auditLogs.createdAt))
      .limit(100);

    const overrides = await db
      .select()
      .from(userPermissionOverrides)
      .where(eq(userPermissionOverrides.userId, userId));

    return NextResponse.json({
      user: userRow,
      logins,
      activities,
      overrides,
    });
  } catch (error) {
    console.error("GET /api/users/[id] error:", error);
    return NextResponse.json({ error: "خطا در دریافت اطلاعات کاربر" }, { status: 500 });
  }
}

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requirePermission("users", "edit");
    if ("error" in auth) return auth.error;

    const { id } = await params;
    const targetUserId = Number(id);
    if (!Number.isInteger(targetUserId)) {
      return NextResponse.json({ error: "شناسه کاربر نامعتبر است" }, { status: 400 });
    }

    const body = await req.json();
    const meta = await getRequestMeta(req);

    const [target] = await db
      .select()
      .from(users)
      .where(eq(users.id, targetUserId))
      .limit(1);
    if (!target) {
      return NextResponse.json({ error: "کاربر یافت نشد" }, { status: 404 });
    }

    // Prevent disabling/blocking the primary super admin by non-self or removing own admin access
    if (
      target.username === "admin" &&
      body.status &&
      body.status !== "active"
    ) {
      return NextResponse.json(
        { error: "امکان مسدود یا غیرفعال کردن مدیر اصلی اولیه (admin) وجود ندارد" },
        { status: 400 }
      );
    }

    await db.transaction(async (tx) => {
      const updates: Record<string, unknown> = { updatedAt: new Date() };
      const actionNotes: string[] = [];

      if (body.fullName !== undefined) {
        updates.fullName = body.fullName ? String(body.fullName).trim() : null;
      }

      if (body.phone !== undefined) {
        updates.phone = String(body.phone).trim();
      }

      if (body.status !== undefined) {
        const allowed = ["pending", "active", "inactive", "blocked", "rejected"];
        if (!allowed.includes(body.status)) {
          throw new Error("وضعیت کاربر نامعتبر است");
        }
        updates.status = body.status;
        if (body.status === "active" && target.status === "pending") {
          updates.approvedBy = auth.user.id;
          updates.approvedAt = new Date();
          actionNotes.push("تأیید عضویت");
        } else {
          actionNotes.push(`تغییر وضعیت به ${body.status}`);
        }

        if (body.status !== "active") {
          // Revoke all active sessions immediately
          await tx
            .update(userSessions)
            .set({ revokedAt: new Date() })
            .where(eq(userSessions.userId, targetUserId));
        }
      }

      if (body.roleId !== undefined) {
        const newRoleId = Number(body.roleId);
        const [r] = await tx.select().from(roles).where(eq(roles.id, newRoleId)).limit(1);
        if (!r) throw new Error("نقش انتخاب‌شده یافت نشد");
        if (target.username === "admin" && r.slug !== "super_admin") {
          throw new Error("نقش مدیر اصلی اولیه قابل تغییر نیست");
        }
        updates.roleId = newRoleId;
        actionNotes.push(`تغییر نقش به ${r.nameFa}`);
      }

      if (body.newPassword) {
        const np = String(body.newPassword);
        if (np.length < 6) {
          throw new Error("رمز عبور بازنشانی شده باید حداقل ۶ کاراکتر باشد");
        }
        updates.passwordHash = await hashPassword(np);
        updates.mustChangePassword = body.forcePasswordChange !== false;
        updates.failedLoginAttempts = 0;
        updates.lockedUntil = null;
        actionNotes.push("بازنشانی رمز عبور");
      }

      await tx.update(users).set(updates).where(eq(users.id, targetUserId));

      if (Array.isArray(body.permissionOverrides)) {
        await tx
          .delete(userPermissionOverrides)
          .where(eq(userPermissionOverrides.userId, targetUserId));
        for (const ov of body.permissionOverrides as Array<{
          permissionId: number;
          granted: boolean;
        }>) {
          await tx.insert(userPermissionOverrides).values({
            userId: targetUserId,
            permissionId: Number(ov.permissionId),
            granted: Boolean(ov.granted),
          });
        }
        actionNotes.push("به‌روزرسانی دسترسی‌های اختصاصی");
      }

      await recordAuditLog(tx, {
        userId: auth.user.id,
        username: auth.user.username,
        action: "update_user",
        module: "users",
        entityType: "user",
        entityId: targetUserId,
        beforeData: {
          status: target.status,
          roleId: target.roleId,
          phone: target.phone,
        },
        afterData: {
          status: updates.status ?? target.status,
          roleId: updates.roleId ?? target.roleId,
          notes: actionNotes,
        },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        description: `ویرایش کاربر «${target.username}»: ${actionNotes.join("، ") || "به‌روزرسانی اطلاعات"}`,
      });
    });

    return NextResponse.json({ ok: true, message: "تغییرات کاربر با موفقیت ذخیره شد" });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "خطا در ویرایش کاربر";
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}

export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requirePermission("users", "delete");
    if ("error" in auth) return auth.error;

    const { id } = await params;
    const targetUserId = Number(id);
    const meta = await getRequestMeta(req);

    const [target] = await db
      .select()
      .from(users)
      .where(eq(users.id, targetUserId))
      .limit(1);
    if (!target) {
      return NextResponse.json({ error: "کاربر یافت نشد" }, { status: 404 });
    }
    if (target.username === "admin") {
      return NextResponse.json(
        { error: "امکان حذف دسترسی مدیر اصلی وجود ندارد" },
        { status: 400 }
      );
    }

    await db.transaction(async (tx) => {
      // Never physically delete users who may have financial records; revoke access cleanly
      await tx
        .update(users)
        .set({ status: "inactive", updatedAt: new Date() })
        .where(eq(users.id, targetUserId));
      await tx
        .update(userSessions)
        .set({ revokedAt: new Date() })
        .where(eq(userSessions.userId, targetUserId));

      await recordAuditLog(tx, {
        userId: auth.user.id,
        username: auth.user.username,
        action: "revoke_user_access",
        module: "users",
        entityType: "user",
        entityId: targetUserId,
        beforeData: { status: target.status },
        afterData: { status: "inactive" },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        description: `حذف دسترسی کاربر «${target.username}»`,
      });
    });

    return NextResponse.json({ ok: true, message: "دسترسی کاربر با موفقیت حذف شد" });
  } catch (error) {
    console.error("DELETE /api/users/[id] error:", error);
    return NextResponse.json({ error: "خطا در حذف دسترسی کاربر" }, { status: 500 });
  }
}
