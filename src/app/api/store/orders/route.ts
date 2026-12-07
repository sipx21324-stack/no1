import { NextResponse } from "next/server";
import { getRequestMeta } from "@/lib/auth";
import { requirePortalCustomer } from "@/lib/customer-auth";
import { listCustomerOrders, placeStoreOrder } from "@/lib/store-orders";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const auth = await requirePortalCustomer(req);
    if ("error" in auth) return auth.error;
    return NextResponse.json({ orders: await listCustomerOrders(auth.customer.id) });
  } catch (error) {
    console.error("store orders list error:", error);
    return NextResponse.json({ error: "خطا در خواندن سفارش‌ها" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const auth = await requirePortalCustomer(req);
    if ("error" in auth) return auth.error;
    const body = await req.json();
    const meta = await getRequestMeta(req);
    const order = await placeStoreOrder({
      customer: auth.customer,
      items: Array.isArray(body.items) ? body.items : [],
      notes: body.notes ? String(body.notes) : undefined,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
    return NextResponse.json(
      {
        ok: true,
        order,
        message: "سفارش ثبت شد، موجودی انبار کسر شد و روی حساب باشگاه شما منظور گردید",
      },
      { status: 201 }
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "ثبت سفارش انجام نشد";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
