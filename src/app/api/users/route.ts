import { NextResponse } from "next/server";
import { db } from "@/db";
import {
  users,
  roles,
  permissions,
  userPermissionOverrides,
  loginLogs,
  auditLogs,
} from "@/db/schema";
import { desc, eq } from "drizzle-orm";
import { requirePermission } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const auth = await requirePermission("users", "view");
    if ("error" in auth) return auth.error;

    const userRows = await db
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
      .orderBy(desc(users.createdAt));

    const allRoles = await db.select().from(roles).orderBy(roles.id);
    const allPerms = await db.select().from(permissions).orderBy(permissions.id);
    const overrides = await db.select().from(userPermissionOverrides);

    const recentLogins = await db
      .select()
      .from(loginLogs)
      .orderBy(desc(loginLogs.createdAt))
      .limit(100);

    const recentActivities = await db
      .select()
      .from(auditLogs)
      .orderBy(desc(auditLogs.createdAt))
      .limit(100);

    return NextResponse.json({
      users: userRows,
      roles: allRoles,
      permissions: allPerms,
      overrides,
      recentLogins,
      recentActivities,
    });
  } catch (error) {
    console.error("GET /api/users error:", error);
    return NextResponse.json({ error: "خطا در دریافت لیست کاربران" }, { status: 500 });
  }
}
