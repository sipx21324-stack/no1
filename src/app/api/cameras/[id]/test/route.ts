import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth";
import { getCameraById, probeCamera } from "@/lib/cameras";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const auth = await requirePermission("cameras", "view");
    if ("error" in auth) return auth.error;
    const id = Number((await ctx.params).id);
    const camera = await getCameraById(id);
    if (!camera) {
      return NextResponse.json({ error: "دوربین پیدا نشد" }, { status: 404 });
    }
    const result = await probeCamera(camera);
    return NextResponse.json(result, { status: result.ok ? 200 : 502 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "تست انجام نشد";
    return NextResponse.json({ ok: false, message }, { status: 500 });
  }
}
