import { NextResponse } from "next/server";
import { getRequestMeta } from "@/lib/auth";
import { requirePortalCustomer } from "@/lib/customer-auth";
import { chargeCustomerAccount } from "@/lib/store-account";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const auth = await requirePortalCustomer(req);
    if ("error" in auth) return auth.error;
    const body = await req.json();
    const meta = await getRequestMeta(req);
    const result = await chargeCustomerAccount({
      customer: auth.customer,
      amount: Number(body.amount),
      paymentMethod: body.paymentMethod,
      reference: body.reference ? String(body.reference) : undefined,
      notes: body.notes ? String(body.notes) : undefined,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
    return NextResponse.json({
      ok: true,
      ...result,
      message: "شارژ در ERP ثبت شد و موجودی حساب همگام شد",
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "شارژ انجام نشد";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
