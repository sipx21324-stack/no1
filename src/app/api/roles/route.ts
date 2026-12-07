import { NextResponse } from "next/server";
import { db } from "@/db";
import { roles, permissions, rolePermissions } from "@/db/schema";
import { eq } from "drizzle-orm";
import { requirePermission, getRequestMeta } from "@/lib/auth";
import { recordAuditLog } from "@/lib/audit";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const auth = await requirePermission("roles", "view");
    if ("error" in auth) return auth.error;

    const allRoles = await db.select().from(roles).orderBy(roles.id);
    const allPerms = await db.select().from(permissions).orderBy(permissions.id);
    const mappings = await db.select().from(rolePermissions);

    return NextResponse.json({
      roles: allRoles,
      permissions: allPerms,
      rolePermissions: mappings,
    });
  } catch (error) {
    console.error("GET /api/roles error:", error);
    return NextResponse.json({ error: "خطا در دریافت نقش‌ها" }, { status: 500 });
  }
}

export async function PATCH(req: Request) {
  try {
    const auth = await requirePermission("roles", "edit");
    if ("error" in auth) return auth.error;

    const body = await req.json();
    const roleId = Number(body.roleId);
    const permissionIds: number[] = Array.isArray(body.permissionIds)
      ? body.permissionIds.map(Number)
      : [];

    const [role] = await db.select().from(roles).where(eq(roles.id, roleId)).limit(1);
    if (!role) {
      return NextResponse.json({ error: "نقش یافت نشد" }, { status: 404 });
    }
    if (role.slug === "super_admin") {
      return NextResponse.json(
        { error: "دسترسی‌های مدیر اصلی همواره کامل است و قابل کاهش نیست" },
        { status: 400 }
      );
    }

    const meta = await getRequestMeta(req);

    await db.transaction(async (tx) => {
      await tx.delete(rolePermissions).where(eq(rolePermissions.roleId, roleId));
      for (const pid of permissionIds) {
        await tx
          .insert(rolePermissions)
          .values({ roleId, permissionId: pid })
          .onConflictDoNothing();
      }
      await recordAuditLog(tx, {
        userId: auth.user.id,
        username: auth.user.username,
        action: "update_role_permissions",
        module: "roles",
        entityType: "role",
        entityId: roleId,
        afterData: { permissionCount: permissionIds.length },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        description: `به‌روزرسانی ماتریس دسترسی نقش «${role.nameFa}»`,
      });
    });

    return NextResponse.json({ ok: true, message: "دسترسی‌های نقش با موفقیت ذخیره شد" });
  } catch (error) {
    console.error("PATCH /api/roles error:", error);
    return NextResponse.json({ error: "خطا در به‌روزرسانی نقش" }, { status: 500 });
  }
}
