import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth";
import { buildStationAndroidPackage } from "@/lib/androidPackage";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function packageServer(req: Request): string {
  const url = new URL(req.url);
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? url.host;
  const proto = (req.headers.get("x-forwarded-proto") ?? url.protocol.replace(":", "")).split(",")[0].trim();
  if (host.startsWith("127.") || host.startsWith("localhost") || host.startsWith("[::1]")) {
    return "http://45.146.241.163:3000";
  }
  return `${proto}://${host}`;
}

export async function GET(req: Request, ctx: { params: Promise<{ code: string }> }) {
  try {
    const auth = await requirePermission("games", "edit");
    if ("error" in auth) return auth.error;
    const { code } = await ctx.params;
    const file = await buildStationAndroidPackage(code, packageServer(req));
    return new NextResponse(new Uint8Array(file.zip), {
      status: 200,
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="${file.filename}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "ساخت بسته اندروید تی‌وی انجام نشد";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
