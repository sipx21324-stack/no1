import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth";
import { fridgeIngestToken, fridgeTokenMatches, insertFridgeOut, listFridgeOut } from "@/lib/fridge";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const auth = await requirePermission("inventory", "view");
    if ("error" in auth) return auth.error;
    const url = new URL(req.url);
    const limit = Math.min(200, Math.max(1, Number(url.searchParams.get("limit") ?? 50)));
    return NextResponse.json({ events: await listFridgeOut(limit) });
  } catch (error) {
    console.error("list fridge events error:", error);
    return NextResponse.json({ error: "خطا در خواندن رویداد یخچال" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const expected = await fridgeIngestToken();
    const provided = req.headers.get("x-fridge-token") ?? "";
    if (!expected || !provided || !fridgeTokenMatches(provided, expected)) {
      return NextResponse.json({ error: "توکن دوربین یخچال نامعتبر است" }, { status: 401 });
    }
    const body = await req.json();
    if (body.direction && body.direction !== "out") {
      return NextResponse.json(
        { error: "این سرویس فقط خروج کالا از یخچال را ثبت می‌کند" },
        { status: 400 }
      );
    }
    const occurredAt = body.occurredAt ? new Date(String(body.occurredAt)) : new Date();
    if (Number.isNaN(occurredAt.getTime())) {
      return NextResponse.json({ error: "زمان رویداد نامعتبر است" }, { status: 400 });
    }
    const confidence =
      body.confidence === undefined || body.confidence === null ? null : Number(body.confidence);
    const created = await insertFridgeOut({
      occurredAt,
      cameraCode: String(body.cameraCode ?? "cafe-fridge"),
      itemLabel: String(body.itemLabel ?? ""),
      confidence: Number.isFinite(confidence) ? confidence : null,
      snapshotNote: body.snapshotNote ? String(body.snapshotNote).slice(0, 200) : null,
    });
    return NextResponse.json(created, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "خطا در ثبت خروج کالا";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
