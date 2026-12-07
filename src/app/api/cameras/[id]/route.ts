import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth";
import { deleteCamera, getCameraById, updateCamera } from "@/lib/cameras";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const auth = await requirePermission("cameras", "view");
    if ("error" in auth) return auth.error;
    const id = Number((await ctx.params).id);
    const camera = await getCameraById(id);
    if (!camera) return NextResponse.json({ error: "دوربین پیدا نشد" }, { status: 404 });
    return NextResponse.json({
      camera: {
        id: camera.id,
        nameFa: camera.nameFa,
        host: camera.host,
        port: camera.port,
        username: camera.username,
        hasPassword: Boolean(camera.password),
        streamPath: camera.streamPath,
        protocol: camera.protocol,
        isActive: camera.isActive,
        sortOrder: camera.sortOrder,
        notes: camera.notes,
        streamUrl: `/api/cameras/${camera.id}/stream`,
        snapshotUrl: `/api/cameras/${camera.id}/snapshot`,
      },
    });
  } catch (error) {
    return NextResponse.json({ error: "خطا در خواندن دوربین" }, { status: 500 });
  }
}

export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const auth = await requirePermission("cameras", "edit");
    if ("error" in auth) return auth.error;
    const id = Number((await ctx.params).id);
    const body = await req.json();
    const camera = await updateCamera(id, {
      nameFa: body.nameFa != null ? String(body.nameFa) : undefined,
      host: body.host != null ? String(body.host) : undefined,
      port: body.port != null ? Number(body.port) : undefined,
      username: body.username != null ? String(body.username) : undefined,
      password: body.password != null ? String(body.password) : undefined,
      streamPath: body.streamPath != null ? String(body.streamPath) : undefined,
      protocol: body.protocol != null ? String(body.protocol) : undefined,
      authMode: body.authMode != null ? String(body.authMode) : undefined,
      mjpegUrl: body.mjpegUrl !== undefined ? (body.mjpegUrl ? String(body.mjpegUrl) : null) : undefined,
      isActive: body.isActive != null ? Boolean(body.isActive) : undefined,
      sortOrder: body.sortOrder != null ? Number(body.sortOrder) : undefined,
      notes: body.notes != null ? String(body.notes) : undefined,
    });
    return NextResponse.json({ ok: true, camera });
  } catch (error) {
    const message = error instanceof Error ? error.message : "ویرایش انجام نشد";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const auth = await requirePermission("cameras", "delete");
    if ("error" in auth) return auth.error;
    const id = Number((await ctx.params).id);
    await deleteCamera(id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "حذف انجام نشد";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
