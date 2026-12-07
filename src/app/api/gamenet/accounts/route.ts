import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth";
import { createGamenetAccount, listGamenetAccounts } from "@/lib/gamenet";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const auth = await requirePermission("games", "view");
    if ("error" in auth) return auth.error;
    return NextResponse.json({ accounts: await listGamenetAccounts() });
  } catch (error) {
    console.error("list gamenet accounts error:", error);
    return NextResponse.json({ error: "خطا در خواندن حساب‌های بازی" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const auth = await requirePermission("games", "create");
    if ("error" in auth) return auth.error;
    const body = await req.json();
    const created = await createGamenetAccount({
      username: String(body.username ?? ""),
      password: String(body.password ?? ""),
      displayName: body.displayName ? String(body.displayName) : undefined,
      openingCredit: Number(body.openingCredit ?? 0),
    });
    return NextResponse.json(created, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "خطا در ساخت حساب بازی";
    const duplicate = message.includes("unique") || message.includes("duplicate");
    return NextResponse.json(
      { error: duplicate ? "این نام کاربری قبلاً ثبت شده است" : message },
      { status: duplicate ? 409 : 400 }
    );
  }
}
