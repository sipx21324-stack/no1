import { NextResponse } from "next/server";
import { requirePortalCustomer } from "@/lib/customer-auth";
import { getCustomerAccountSnapshot, listWalletLedger } from "@/lib/store-account";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const auth = await requirePortalCustomer(req);
    if ("error" in auth) return auth.error;
    const limit = Number(new URL(req.url).searchParams.get("limit") ?? 80);
    const [account, ledger] = await Promise.all([
      getCustomerAccountSnapshot(auth.customer.id),
      listWalletLedger(auth.customer.id, limit),
    ]);
    return NextResponse.json({ account, ledger });
  } catch (error) {
    console.error("store wallet error:", error);
    return NextResponse.json({ error: "خطا در خواندن ولت" }, { status: 500 });
  }
}
