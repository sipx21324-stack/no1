import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { db } from "@/db";
import { systemSettings, notifications } from "@/db/schema";
import { eq, sql } from "drizzle-orm";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const user = await getCurrentUser(req);
    if (!user) {
      return NextResponse.json({ user: null }, { status: 401 });
    }

    const settingsRows = await db
      .select({
        key: systemSettings.key,
        value: systemSettings.value,
        isSecret: systemSettings.isSecret,
      })
      .from(systemSettings);

    const publicSettings: Record<string, string> = {};
    for (const s of settingsRows) {
      if (!s.isSecret) {
        publicSettings[s.key] = s.value;
      }
    }

    const [unreadRow] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(notifications)
      .where(eq(notifications.isRead, false));

    return NextResponse.json({
      user,
      settings: publicSettings,
      unreadNotifications: unreadRow?.count ?? 0,
    });
  } catch (error) {
    console.error("Auth me error:", error);
    return NextResponse.json({ error: "خطا در بررسی نشست" }, { status: 500 });
  }
}
