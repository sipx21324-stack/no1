import { NextResponse } from "next/server";
import { getCustomerFromRequest } from "@/lib/customer-auth";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const customer = await getCustomerFromRequest(req);
  if (!customer) {
    return NextResponse.json({ error: "وارد نشده‌اید" }, { status: 401 });
  }
  return NextResponse.json({ customer });
}
