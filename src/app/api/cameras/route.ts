import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth";
import { createCamera, listCameras } from "@/lib/cameras";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const auth = await requirePermission("cameras", "view");
    if ("error" in auth) return auth.error;
    const includeSecret = new URL(req.url).searchParams.get("secrets") === "1";
    if (includeSecret) {
      const edit = await requirePermission("cameras", "edit");
      if ("error" in edit) return edit.error;
    }
    const activeOnly = new URL(req.url).searchParams.get("active") === "1";
    return NextResponse.json({
      cameras: await listCameras({ activeOnly, includeSecret }),
    });
  } catch (error) {
    console.error("list cameras error:", error);
    return NextResponse.json({ error: "خطا در خواندن دوربین‌ها" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const auth = await requirePermission("cameras", "create");
    if ("error" in auth) return auth.error;
    const body = await req.json();
    const camera = await createCamera({
      nameFa: String(body.nameFa ?? ""),
      host: String(body.host ?? ""),
      port: body.port != null ? Number(body.port) : 554,
      username: body.username != null ? String(body.username) : "admin",
      password: body.password != null ? String(body.password) : "",
      streamPath: body.streamPath != null ? String(body.streamPath) : undefined,
      protocol: body.protocol != null ? String(body.protocol) : "rtsp",
      authMode: body.authMode != null ? String(body.authMode) : "userinfo",
      mjpegUrl: body.mjpegUrl != null ? String(body.mjpegUrl) : null,
      isActive: body.isActive !== false,
      sortOrder: body.sortOrder != null ? Number(body.sortOrder) : 0,
      notes: body.notes != null ? String(body.notes) : null,
    });
    return NextResponse.json({ ok: true, camera }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "ثبت دوربین انجام نشد";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
