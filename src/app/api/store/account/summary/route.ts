import { NextResponse } from "next/server";
import { requirePortalCustomer } from "@/lib/customer-auth";
import { getTodaySummary } from "@/lib/store-account";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const auth = await requirePortalCustomer(req);
    if ("error" in auth) return auth.error;
    return NextResponse.json(await getTodaySummary(auth.customer.id));
  } catch (error) {
    console.error("store summary error:", error);
    return NextResponse.json({ error: "خطا در خواندن خلاصه حساب" }, { status: 500 });
  }
}
