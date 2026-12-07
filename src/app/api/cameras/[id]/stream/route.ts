import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth";
import { getCameraById, openRtspMjpegStream } from "@/lib/cameras";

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

    const mjpegUrl = (camera as { mjpegUrl?: string | null }).mjpegUrl?.trim();
    if (mjpegUrl) {
      const upstream = await fetch(mjpegUrl, { cache: "no-store" });
      if (!upstream.ok || !upstream.body) {
        return NextResponse.json(
          { error: `رله MJPEG پاسخ نداد (HTTP ${upstream.status})` },
          { status: 502 }
        );
      }
      return new NextResponse(upstream.body, {
        status: 200,
        headers: {
          "Content-Type":
            upstream.headers.get("content-type") ||
            "multipart/x-mixed-replace; boundary=ffserver",
          "Cache-Control": "no-cache, no-store, must-revalidate",
          Pragma: "no-cache",
          Connection: "close",
        },
      });
    }

    const { proc, firstChunk } = await openRtspMjpegStream(camera);
    let closed = false;

    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(firstChunk));

        const cleanup = () => {
          if (closed) return;
          closed = true;
          try {
            proc.kill("SIGKILL");
          } catch {
            // ignore
          }
          try {
            controller.close();
          } catch {
            // ignore
          }
        };

        proc.stdout?.on("data", (chunk: Buffer) => {
          if (closed) return;
          try {
            controller.enqueue(new Uint8Array(chunk));
          } catch {
            cleanup();
          }
        });

        proc.on("close", () => cleanup());
        proc.on("error", () => cleanup());
      },
      cancel() {
        closed = true;
        try {
          proc.kill("SIGKILL");
        } catch {
          // ignore
        }
      },
    });

    return new NextResponse(stream, {
      status: 200,
      headers: {
        "Content-Type": "multipart/x-mixed-replace; boundary=ffserver",
        "Cache-Control": "no-cache, no-store, must-revalidate",
        Pragma: "no-cache",
        Connection: "close",
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "استریم شروع نشد";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
