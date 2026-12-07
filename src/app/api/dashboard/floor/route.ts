import { NextResponse } from "next/server";
import { hasPermission, requireAuth } from "@/lib/auth";
import { floorLive } from "@/lib/gamenet";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const auth = await requireAuth();
    if ("error" in auth) return auth.error;
    if (!hasPermission(auth.user, "dashboard", "view") && !hasPermission(auth.user, "games", "view")) {
      return NextResponse.json({ error: "شما مجوز دسترسی به این عملیات را ندارید" }, { status: 403 });
    }
    return NextResponse.json(await floorLive());
  } catch (error) {
    console.error("floor dashboard error:", error);
    return NextResponse.json({ error: "خطا در خواندن نمای بازی‌ها" }, { status: 500 });
  }
}
