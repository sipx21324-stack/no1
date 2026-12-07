import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth";
import { listSessionReport } from "@/lib/gamenet";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const auth = await requirePermission("games", "view");
    if ("error" in auth) return auth.error;
    const limit = Number(new URL(req.url).searchParams.get("limit") ?? 80);
    return NextResponse.json(await listSessionReport(limit));
  } catch (error) {
    console.error("session report error:", error);
    return NextResponse.json({ error: "خطا در گزارش سشن‌ها" }, { status: 500 });
  }
}
