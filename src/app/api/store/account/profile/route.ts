import { NextResponse } from "next/server";
import { requirePortalCustomer } from "@/lib/customer-auth";
import {
  changeCustomerPassword,
  getCustomerAccountSnapshot,
  updateCustomerProfile,
} from "@/lib/store-account";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const auth = await requirePortalCustomer(req);
    if ("error" in auth) return auth.error;
    return NextResponse.json({ account: await getCustomerAccountSnapshot(auth.customer.id) });
  } catch (error) {
    return NextResponse.json({ error: "خطا در خواندن پروفایل" }, { status: 500 });
  }
}

export async function PATCH(req: Request) {
  try {
    const auth = await requirePortalCustomer(req);
    if ("error" in auth) return auth.error;
    const body = await req.json();

    if (body.action === "password") {
      await changeCustomerPassword(auth.customer, {
        currentPassword: String(body.currentPassword ?? ""),
        newPassword: String(body.newPassword ?? ""),
      });
      return NextResponse.json({ ok: true, message: "رمز عبور تغییر کرد" });
    }

    const account = await updateCustomerProfile(auth.customer, {
      firstName: body.firstName ? String(body.firstName) : undefined,
      lastName: body.lastName ? String(body.lastName) : undefined,
    });
    return NextResponse.json({ ok: true, account });
  } catch (error) {
    const message = error instanceof Error ? error.message : "ذخیره پروفایل انجام نشد";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
