import { NextResponse } from "next/server";
import {
  loginClubCustomer,
  setCustomerSessionCookie,
} from "@/lib/customer-auth";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const result = await loginClubCustomer({
      phone: String(body.phone ?? ""),
      password: String(body.password ?? ""),
      req,
    });
    const res = NextResponse.json({
      ok: true,
      customer: result.customer,
      token: result.rawToken,
      expiresAt: result.expiresAt.toISOString(),
    });
    setCustomerSessionCookie(res, result.rawToken, result.expiresAt, req);
    return res;
  } catch (error) {
    const message = error instanceof Error ? error.message : "ورود انجام نشد";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
