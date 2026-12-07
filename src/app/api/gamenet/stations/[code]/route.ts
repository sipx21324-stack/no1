import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth";
import { updateStationPricing } from "@/lib/gamenet";

export const dynamic = "force-dynamic";

export async function PATCH(req: Request, ctx: { params: Promise<{ code: string }> }) {
  try {
    const auth = await requirePermission("games", "edit");
    if ("error" in auth) return auth.error;
    const { code } = await ctx.params;
    const body = await req.json();
    const updated = await updateStationPricing(code, {
      ratePerHour: Number(body.ratePerHour),
      minPlayMinutes: Number(body.minPlayMinutes),
      nameFa: body.nameFa ? String(body.nameFa) : undefined,
    });
    return NextResponse.json({ ok: true, station: updated });
  } catch (error) {
    const message = error instanceof Error ? error.message : "ذخیره تنظیمات انجام نشد";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
