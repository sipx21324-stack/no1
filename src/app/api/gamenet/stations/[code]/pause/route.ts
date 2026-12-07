import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth";
import { setStationPause } from "@/lib/gamenet";

export const dynamic = "force-dynamic";

export async function POST(req: Request, ctx: { params: Promise<{ code: string }> }) {
  try {
    const auth = await requirePermission("games", "edit");
    if ("error" in auth) return auth.error;
    const { code } = await ctx.params;
    const body = await req.json().catch(() => ({}));
    const paused = body.paused !== false && body.paused !== "false" && body.paused !== 0;
    const result = await setStationPause(code, Boolean(paused));
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    const message = error instanceof Error ? error.message : "تغییر وضعیت pause انجام نشد";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
