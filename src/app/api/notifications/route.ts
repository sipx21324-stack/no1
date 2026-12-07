import { NextResponse } from "next/server";
import { db } from "@/db";
import { notifications } from "@/db/schema";
import { desc, eq } from "drizzle-orm";
import { requirePermission } from "@/lib/auth";
import { refreshSystemExpiryAndStockAlerts } from "@/lib/notifications";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const auth = await requirePermission("notifications", "view");
    if ("error" in auth) return auth.error;

    const url = new URL(req.url);
    if (url.searchParams.get("refresh") === "1") {
      await refreshSystemExpiryAndStockAlerts();
    }

    const rows = await db
      .select()
      .from(notifications)
      .orderBy(desc(notifications.createdAt))
      .limit(150);

    const unreadCount = rows.filter((r) => !r.isRead).length;

    return NextResponse.json({ notifications: rows, unreadCount });
  } catch (error) {
    console.error("GET /api/notifications error:", error);
    return NextResponse.json({ error: "خطا در دریافت اعلان‌ها" }, { status: 500 });
  }
}

export async function PATCH(req: Request) {
  try {
    const auth = await requirePermission("notifications", "edit");
    if ("error" in auth) return auth.error;

    const body = await req.json();
    if (body.markAllRead) {
      await db
        .update(notifications)
        .set({ isRead: true, readBy: auth.user.id, readAt: new Date() })
        .where(eq(notifications.isRead, false));
    } else if (body.id) {
      await db
        .update(notifications)
        .set({ isRead: true, readBy: auth.user.id, readAt: new Date() })
        .where(eq(notifications.id, Number(body.id)));
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("PATCH /api/notifications error:", error);
    return NextResponse.json({ error: "خطا در به‌روزرسانی اعلان" }, { status: 500 });
  }
}
