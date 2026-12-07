import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth";
import { staffCloseStation, staffOpenStation } from "@/lib/gamenet";

export const dynamic = "force-dynamic";

export async function POST(req: Request, ctx: { params: Promise<{ code: string }> }) {
  try {
    const auth = await requirePermission("games", "edit");
    if ("error" in auth) return auth.error;
    const { code } = await ctx.params;
    const body = await req.json();
    const action = String(body.action ?? "");

    if (action === "close") {
      const result = await staffCloseStation(code);
      return NextResponse.json({ ok: true, ...result });
    }

    if (action === "open") {
      const rawMode = String(body.mode ?? "guest");
      const mode =
        rawMode === "user" ? "user" : rawMode === "customer" ? "customer" : "guest";
      const result = await staffOpenStation({
        code,
        mode,
        minutes: Number(body.minutes),
        username: body.username ? String(body.username) : undefined,
        password: body.password ? String(body.password) : undefined,
        guestName: body.guestName ? String(body.guestName) : undefined,
        customerId: body.customerId ? Number(body.customerId) : undefined,
      });
      return NextResponse.json({ ok: true, ...result }, { status: 201 });
    }

    return NextResponse.json({ error: "عملیات نامعتبر است" }, { status: 400 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "خطا در کنترل سشن";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
