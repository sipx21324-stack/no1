import { NextResponse } from "next/server";
import { db } from "@/db";
import { auditLogs } from "@/db/schema";
import { desc } from "drizzle-orm";
import { requirePermission } from "@/lib/auth";
import { parseFlexibleDate } from "@/lib/jalali";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const auth = await requirePermission("audit_logs", "view");
    if ("error" in auth) return auth.error;

    const url = new URL(req.url);
    const mod = url.searchParams.get("module") ?? "";
    const q = (url.searchParams.get("q") ?? "").trim().toLowerCase();
    const startDate = parseFlexibleDate(url.searchParams.get("startDate"), false);
    const endDate = parseFlexibleDate(url.searchParams.get("endDate"), true);

    const rows = await db
      .select()
      .from(auditLogs)
      .orderBy(desc(auditLogs.createdAt))
      .limit(400);

    const filtered = rows.filter((r) => {
      if (mod && r.module !== mod) return false;
      if (startDate && r.createdAt < startDate) return false;
      if (endDate && r.createdAt > endDate) return false;
      if (q) {
        const text = `${r.username ?? ""} ${r.action} ${r.module} ${r.description} ${r.ipAddress ?? ""}`.toLowerCase();
        if (!text.includes(q)) return false;
      }
      return true;
    });

    return NextResponse.json({ logs: filtered });
  } catch (error) {
    console.error("GET /api/audit-logs error:", error);
    return NextResponse.json({ error: "خطا در دریافت گزارش تغییرات" }, { status: 500 });
  }
}
