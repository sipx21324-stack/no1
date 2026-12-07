import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth";
import { captureSnapshot, getCameraById } from "@/lib/cameras";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const auth = await requirePermission("cameras", "view");
    if ("error" in auth) return auth.error;
    const id = Number((await ctx.params).id);
    const camera = await getCameraById(id);
    if (!camera || !camera.isActive) {
      return NextResponse.json({ error: "دوربین فعال پیدا نشد" }, { status: 404 });
    }
    const jpeg = await captureSnapshot(camera);
    return new NextResponse(new Uint8Array(jpeg), {
      status: 200,
      headers: {
        "Content-Type": "image/jpeg",
        "Cache-Control": "no-store, max-age=0",
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "اسنپ‌شات گرفته نشد";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
