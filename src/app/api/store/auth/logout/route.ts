import { NextResponse } from "next/server";
import {
  clearCustomerSessionCookie,
  revokeCustomerSession,
} from "@/lib/customer-auth";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  await revokeCustomerSession(req);
  const res = NextResponse.json({ ok: true });
  clearCustomerSessionCookie(res, req);
  return res;
}
