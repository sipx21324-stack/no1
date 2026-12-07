import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth";
import { chargeGamenetAccount } from "@/lib/gamenet";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const auth = await requirePermission("games", "edit");
    if ("error" in auth) return auth.error;
    const body = await req.json();
    const updated = await chargeGamenetAccount({
      accountId: body.accountId ? Number(body.accountId) : undefined,
      username: body.username ? String(body.username) : undefined,
      amount: Number(body.amount),
    });
    return NextResponse.json(updated);
  } catch (error) {
    const message = error instanceof Error ? error.message : "خطا در شارژ حساب";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
